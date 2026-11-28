import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Queue } from 'bullmq';
import { eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { ANALYTICS, ASSET_STATUS, ID_LENGTH, JOB_STATUS, assets, jobs, renditions } from '@hovod/db';
import { env, hasExternalRedis, isProduction } from './env.js';
import { db } from './db.js';
import { LOCAL_STORAGE_DIR, isMockS3, writeLocalObject } from './s3.js';

const execFileAsync = promisify(execFile);

/** Keep finished jobs around for inspection, but never let Redis grow unbounded. */
const jobRetention = {
  removeOnComplete: { age: 86_400, count: 1000 },   // 1 day
  removeOnFail: { age: 604_800, count: 1000 },      // 7 days
};

interface MockQueueLike {
  add: (name: string, data: { assetId: string; jobId: string }, opts?: { jobId?: string }) => Promise<unknown>;
  getJob: (id: string) => Promise<null>;
  upsertJobScheduler: (...args: unknown[]) => Promise<void>;
  removeJobScheduler: (id: string) => Promise<void>;
  close: () => Promise<void>;
}

async function generateMockPlaybackAssets(assetId: string): Promise<number> {
  const workDir = await mkdtemp(path.join(os.tmpdir(), `hovod-mock-${assetId}-`));
  try {
    const [asset] = await db.select().from(assets).where(eq(assets.id, assetId)).limit(1);
    const localSourcePath = asset?.sourceKey
      ? path.resolve(LOCAL_STORAGE_DIR, asset.sourceKey.replace(/^\/+/, ''))
      : null;
    const hasLocalSource = Boolean(
      localSourcePath &&
      localSourcePath.startsWith(path.resolve(LOCAL_STORAGE_DIR) + path.sep) &&
      existsSync(localSourcePath),
    );

    const playlistPath = path.join(workDir, 'playlist.m3u8');
    const segPattern = path.join(workDir, 'seg_%03d.ts');
    const thumbPath = path.join(workDir, 'thumbnail.jpg');

    let durationSec = 4;
    let transcoded = false;

    if (hasLocalSource && localSourcePath) {
      try {
        await execFileAsync('ffmpeg', [
          '-y', '-i', localSourcePath,
          '-t', '30',
          '-vf', 'scale=w=min(1280\\,iw):h=-2',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-ar', '44100', '-ac', '2',
          '-hls_time', '4', '-hls_list_size', '0',
          '-hls_segment_filename', segPattern,
          playlistPath,
        ], { timeout: 15_000 });
        await execFileAsync('ffmpeg', [
          '-y', '-i', localSourcePath,
          '-ss', '0.5', '-frames:v', '1',
          '-vf', 'scale=w=1280:h=-2',
          thumbPath,
        ], { timeout: 5_000 }).catch(async () => {
          await execFileAsync('ffmpeg', [
            '-y', '-i', localSourcePath, '-frames:v', '1', thumbPath,
          ], { timeout: 5_000 });
        });
        transcoded = true;
      } catch {
        transcoded = false;
      }
    }

    if (!transcoded) {
      await execFileAsync('ffmpeg', [
        '-y',
        '-f', 'lavfi', '-i', 'color=c=#12121a:s=1280x720:d=4',
        '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
        '-t', '4',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-hls_time', '4', '-hls_list_size', '0',
        '-hls_segment_filename', segPattern,
        playlistPath,
      ], { timeout: 10_000 });
      await execFileAsync('ffmpeg', [
        '-y',
        '-f', 'lavfi', '-i', 'color=c=#181826:s=1280x720:d=1',
        '-frames:v', '1',
        thumbPath,
      ], { timeout: 5_000 });
      durationSec = 4;
    }

    const files = await readdir(workDir);
    for (const file of files) {
      const data = await readFile(path.join(workDir, file));
      if (file === 'playlist.m3u8') {
        await writeLocalObject(`playback/${assetId}/720p/playlist.m3u8`, data, 'application/vnd.apple.mpegurl');
      } else if (file.endsWith('.ts')) {
        await writeLocalObject(`playback/${assetId}/720p/${file}`, data, 'video/mp2t');
      } else if (file === 'thumbnail.jpg') {
        await writeLocalObject(`playback/${assetId}/thumbnail.jpg`, data, 'image/jpeg');
      }
    }

    const masterM3u8 = [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      '#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720',
      '720p/playlist.m3u8',
      '',
    ].join('\n');
    await writeLocalObject(`playback/${assetId}/master.m3u8`, masterM3u8, 'application/vnd.apple.mpegurl');
    await writeLocalObject(`playback/${assetId}/thumbnails/thumbnails.vtt`, 'WEBVTT\n\n', 'text/vtt');

    if (transcoded) {
      try {
        const playlistText = await readFile(playlistPath, 'utf8');
        const extinfs = [...playlistText.matchAll(/#EXTINF:([0-9.]+)/g)];
        const total = extinfs.reduce((sum, m) => sum + Number(m[1] || 0), 0);
        if (total > 0) durationSec = Math.max(1, Math.round(total));
      } catch { /* keep default */ }
    }
    return durationSec;
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

function createMockTranscodeQueue(): MockQueueLike {
  return {
    async add(_name, data) {
      const { assetId, jobId } = data;
      // Simulate worker processing inline in AI Studio when no Redis/FFmpeg worker is running
      setTimeout(async () => {
        try {
          await db.update(jobs)
            .set({ status: JOB_STATUS.PROCESSING, currentStep: 'transcoding' })
            .where(eq(jobs.id, jobId));
          await db.update(assets)
            .set({ status: ASSET_STATUS.PROCESSING })
            .where(eq(assets.id, assetId));

          setTimeout(async () => {
            try {
              let durationSec = 4;
              if (isMockS3()) {
                durationSec = await generateMockPlaybackAssets(assetId).catch(() => 4);
              }
              await db.update(jobs)
                .set({ status: JOB_STATUS.COMPLETED, currentStep: null })
                .where(eq(jobs.id, jobId));
              await db.insert(renditions).ignore().values({
                id: nanoid(ID_LENGTH.JOB),
                assetId,
                quality: '720p',
                width: 1280,
                height: 720,
                bitrateKbps: 3000,
                codec: 'h264',
                playlistPath: `playback/${assetId}/720p/playlist.m3u8`,
              });
              await db.update(assets)
                .set({ status: ASSET_STATUS.READY, durationSec })
                .where(eq(assets.id, assetId));
            } catch (err) {
              console.warn('[AI Studio] Mock transcode completion failed:', (err as Error).message);
            }
          }, 400);
        } catch (err) {
          console.warn('[AI Studio] Mock transcode start failed:', (err as Error).message);
        }
      }, 200);
      return { id: jobId };
    },
    async getJob() { return null; },
    async upsertJobScheduler() {},
    async removeJobScheduler() {},
    async close() {},
  };
}

function createMockAnalyticsQueue(): MockQueueLike {
  return {
    async add() { return {}; },
    async getJob() { return null; },
    async upsertJobScheduler() {},
    async removeJobScheduler() {},
    async close() {},
  };
}

let usingMockRedis = true;
let activeTranscodeQueue: Queue | MockQueueLike = createMockTranscodeQueue();
let activeAnalyticsQueue: Queue | MockQueueLike = createMockAnalyticsQueue();

function canConnectTcp(urlStr: string, timeoutMs = 1200): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(urlStr);
      const host = parsed.hostname || '127.0.0.1';
      const port = Number(parsed.port || (parsed.protocol === 'rediss:' ? 6380 : 6379));
      const socket = net.createConnection({ host, port });
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(ok);
      };
      socket.setTimeout(timeoutMs);
      socket.once('connect', () => done(true));
      socket.once('timeout', () => done(false));
      socket.once('error', () => done(false));
    } catch {
      resolve(false);
    }
  });
}

export async function initQueues(
  logger: { info?: (msg: string) => void; warn: (msg: string) => void } = console,
): Promise<void> {
  if (!hasExternalRedis) {
    if (isProduction) {
      throw new Error('Production mode requires REDIS_URL for real background queues');
    }
    usingMockRedis = true;
    return;
  }
  const reachable = await canConnectTcp(env.REDIS_URL, isProduction ? 5000 : 1200);
  if (!reachable) {
    if (isProduction) {
      throw new Error(`Production Redis unreachable (${env.REDIS_URL})`);
    }
    usingMockRedis = true;
    const logInfo = logger.info ? logger.info.bind(logger) : logger.warn.bind(logger);
    logInfo(`[Dev/Demo] Redis unreachable (${env.REDIS_URL}) — falling back to in-memory queue`);
    return;
  }
  usingMockRedis = false;
  activeTranscodeQueue = new Queue('transcode', {
    connection: { url: env.REDIS_URL },
    defaultJobOptions: {
      ...jobRetention,
      // Safe because the worker is idempotent (renditions rows are reset at job start)
      attempts: 2,
      backoff: { type: 'exponential', delay: 30_000 },
    },
  });
  activeAnalyticsQueue = new Queue(ANALYTICS.QUEUE_NAME, {
    connection: { url: env.REDIS_URL },
    defaultJobOptions: { ...jobRetention },
  });
}

export const transcodeQueue = new Proxy({} as Queue, {
  get(_target, prop, receiver) {
    const val = Reflect.get(activeTranscodeQueue as object, prop, receiver);
    return typeof val === 'function' ? val.bind(activeTranscodeQueue) : val;
  },
});

/** Analytics maintenance (session retention cleanup). Consumed by apps/worker/src/analytics-worker.ts. */
export const analyticsQueue = new Proxy({} as Queue, {
  get(_target, prop, receiver) {
    const val = Reflect.get(activeAnalyticsQueue as object, prop, receiver);
    return typeof val === 'function' ? val.bind(activeAnalyticsQueue) : val;
  },
});

/**
 * Deterministic BullMQ job id for an asset's transcode job (one in-flight job
 * per asset). BullMQ forbids ':' in custom ids, hence the dash.
 * Mirrored in apps/worker/src/index.ts (transcodeJobIdFor).
 */
export function transcodeJobId(assetId: string): string {
  return `transcode-${assetId}`;
}

/**
 * Register the daily session cleanup and drop the v0.x aggregation schedulers
 * (hourly/daily rollups, 30-day event purge) that no longer have a consumer.
 */
export async function scheduleAnalyticsJobs() {
  if (usingMockRedis) return;

  await activeAnalyticsQueue.upsertJobScheduler(
    'analytics-cleanup',
    { every: 86_400_000 },
    { name: 'cleanup', data: { type: 'cleanup', retentionDays: env.ANALYTICS_RETENTION_DAYS } },
  );

  const legacy = new Queue(ANALYTICS.LEGACY_QUEUE_NAME, { connection: { url: env.REDIS_URL } });
  try {
    for (const id of ['hourly-aggregation', 'daily-aggregation', 'cleanup-events']) {
      await legacy.removeJobScheduler(id).catch(() => {});
    }
  } finally {
    await legacy.close();
  }
}
