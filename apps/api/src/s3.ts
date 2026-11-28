import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { nanoid } from 'nanoid';
import { env, hasExternalS3, isProduction } from './env.js';

export const LOCAL_STORAGE_DIR = '/tmp/hovod/storage';
const LOCAL_MULTIPART_DIR = '/tmp/hovod/multipart';

export function resolvePublicAcl(enabled: boolean): 'public-read' | undefined {
  return enabled ? 'public-read' : undefined;
}

export const publicAcl: 'public-read' | undefined = resolvePublicAcl(env.S3_PUBLIC_ACL);

const s3Config = {
  region: env.S3_REGION,
  forcePathStyle: env.S3_FORCE_PATH_STYLE,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  },
};

function safeStoragePath(baseDir: string, key: string): string {
  const clean = key.replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, clean);
  if (!resolved.startsWith(path.resolve(baseDir) + path.sep) && resolved !== path.resolve(baseDir)) {
    throw new Error('Invalid storage key');
  }
  return resolved;
}

async function listRecursive(dir: string, rootDir: string): Promise<Array<{ Key: string; Size: number }>> {
  const out: Array<{ Key: string; Size: number }> = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...await listRecursive(full, rootDir));
    } else if (!entry.name.endsWith('.meta.json')) {
      const st = await stat(full);
      out.push({ Key: path.relative(rootDir, full).split(path.sep).join('/'), Size: st.size });
    }
  }
  return out;
}

export async function writeLocalObject(key: string, body: Buffer | string, contentType = 'application/octet-stream'): Promise<string> {
  const filePath = safeStoragePath(LOCAL_STORAGE_DIR, key);
  await mkdir(path.dirname(filePath), { recursive: true });
  const buf = typeof body === 'string' ? Buffer.from(body) : body;
  await writeFile(filePath, buf);
  await writeFile(`${filePath}.meta.json`, JSON.stringify({ contentType }));
  return `"${createHash('md5').update(buf).digest('hex')}"`;
}

export async function writeLocalPart(uploadId: string, partNumber: number, body: Buffer): Promise<string> {
  const partDir = safeStoragePath(LOCAL_MULTIPART_DIR, uploadId);
  await mkdir(partDir, { recursive: true });
  await writeFile(path.join(partDir, `part-${partNumber}`), body);
  return `"${createHash('md5').update(body).digest('hex')}"`;
}

export async function readLocalObject(key: string): Promise<{ body: Buffer; contentType: string; size: number } | null> {
  try {
    const filePath = safeStoragePath(LOCAL_STORAGE_DIR, key);
    const body = await readFile(filePath);
    let contentType = 'application/octet-stream';
    try {
      const meta = JSON.parse(await readFile(`${filePath}.meta.json`, 'utf8')) as { contentType?: string };
      if (meta.contentType) contentType = meta.contentType;
    } catch {
      if (key.endsWith('.png')) contentType = 'image/png';
      else if (key.endsWith('.jpg') || key.endsWith('.jpeg')) contentType = 'image/jpeg';
      else if (key.endsWith('.webp')) contentType = 'image/webp';
      else if (key.endsWith('.svg')) contentType = 'image/svg+xml';
      else if (key.endsWith('.vtt')) contentType = 'text/vtt';
      else if (key.endsWith('.json')) contentType = 'application/json';
      else if (key.endsWith('.mp4')) contentType = 'video/mp4';
      else if (key.endsWith('.m3u8')) contentType = 'application/vnd.apple.mpegurl';
      else if (key.endsWith('.ts')) contentType = 'video/mp2t';
    }
    return { body, contentType, size: body.length };
  } catch {
    return null;
  }
}

function createMockS3Client(): S3Client {
  const mock = {
    async send(command: unknown) {
      if (command instanceof PutBucketCorsCommand) {
        return {};
      }
      if (command instanceof PutObjectCommand) {
        const { Key, Body, ContentType } = command.input;
        let buf: Buffer;
        if (Buffer.isBuffer(Body)) {
          buf = Body;
        } else if (typeof Body === 'string') {
          buf = Buffer.from(Body);
        } else if (Body && typeof (Body as AsyncIterable<Uint8Array>)[Symbol.asyncIterator] === 'function') {
          const parts: Buffer[] = [];
          for await (const chunk of Body as AsyncIterable<Uint8Array>) {
            parts.push(Buffer.from(chunk));
          }
          buf = Buffer.concat(parts);
        } else {
          buf = Buffer.from(Body as Uint8Array);
        }
        await writeLocalObject(Key!, buf, ContentType);
        return {};
      }
      if (command instanceof HeadObjectCommand) {
        const filePath = safeStoragePath(LOCAL_STORAGE_DIR, command.input.Key!);
        const st = await stat(filePath);
        return { ContentLength: st.size };
      }
      if (command instanceof DeleteObjectCommand) {
        const filePath = safeStoragePath(LOCAL_STORAGE_DIR, command.input.Key!);
        await rm(filePath, { force: true });
        await rm(`${filePath}.meta.json`, { force: true });
        return {};
      }
      if (command instanceof DeleteObjectsCommand) {
        for (const obj of command.input.Delete?.Objects ?? []) {
          if (!obj.Key) continue;
          const filePath = safeStoragePath(LOCAL_STORAGE_DIR, obj.Key);
          await rm(filePath, { force: true });
          await rm(`${filePath}.meta.json`, { force: true });
        }
        return {};
      }
      if (command instanceof ListObjectsV2Command) {
        const prefix = (command.input.Prefix ?? '').replace(/^\/+/, '');
        const all = await listRecursive(LOCAL_STORAGE_DIR, LOCAL_STORAGE_DIR);
        const contents = all.filter((o) => o.Key.startsWith(prefix));
        return { Contents: contents, IsTruncated: false };
      }
      if (command instanceof CreateMultipartUploadCommand) {
        const uploadId = nanoid(16);
        const partDir = safeStoragePath(LOCAL_MULTIPART_DIR, uploadId);
        await mkdir(partDir, { recursive: true });
        await writeFile(path.join(partDir, '_meta.json'), JSON.stringify({
          key: command.input.Key,
          contentType: command.input.ContentType || 'video/mp4',
        }));
        return { UploadId: uploadId };
      }
      if (command instanceof CompleteMultipartUploadCommand) {
        const uploadId = command.input.UploadId!;
        const key = command.input.Key!;
        const partDir = safeStoragePath(LOCAL_MULTIPART_DIR, uploadId);
        let contentType = 'video/mp4';
        try {
          const meta = JSON.parse(await readFile(path.join(partDir, '_meta.json'), 'utf8')) as { contentType?: string };
          if (meta.contentType) contentType = meta.contentType;
        } catch { /* default */ }
        const dest = safeStoragePath(LOCAL_STORAGE_DIR, key);
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, Buffer.alloc(0));
        for (const part of command.input.MultipartUpload?.Parts ?? []) {
          const buf = await readFile(path.join(partDir, `part-${part.PartNumber}`));
          await appendFile(dest, buf);
        }
        await writeFile(`${dest}.meta.json`, JSON.stringify({ contentType }));
        await rm(partDir, { recursive: true, force: true });
        return {};
      }
      if (command instanceof AbortMultipartUploadCommand) {
        const partDir = safeStoragePath(LOCAL_MULTIPART_DIR, command.input.UploadId!);
        await rm(partDir, { recursive: true, force: true });
        return {};
      }
      return {};
    },
  };
  return mock as unknown as S3Client;
}

const mockS3Client = createMockS3Client();
let usingMockS3 = !hasExternalS3 && !isProduction;
let realS3Client: S3Client | null = null;
let realS3PublicClient: S3Client | null = null;

export function isMockS3(): boolean {
  return usingMockS3;
}

export async function initS3(
  logger: { info?: (msg: string) => void; warn: (msg: string) => void } = console,
): Promise<void> {
  if (!hasExternalS3) {
    if (isProduction) {
      throw new Error('Production mode requires S3_ENDPOINT and real object storage');
    }
    usingMockS3 = true;
    env.S3_PUBLIC_BASE_URL = '/local-storage';
    return;
  }
  try {
    await fetch(env.S3_ENDPOINT, { method: 'HEAD', signal: AbortSignal.timeout(isProduction ? 5000 : 1200) });
    realS3Client = new S3Client({ ...s3Config, endpoint: env.S3_ENDPOINT });
    realS3PublicClient = new S3Client({ ...s3Config, endpoint: env.S3_PUBLIC_ENDPOINT || env.S3_ENDPOINT });
    usingMockS3 = false;
  } catch (err) {
    if (isProduction) {
      throw new Error(`Production S3 endpoint unreachable (${(err as Error).message})`);
    }
    usingMockS3 = true;
    env.S3_PUBLIC_BASE_URL = '/local-storage';
    const logInfo = logger.info ? logger.info.bind(logger) : logger.warn.bind(logger);
    logInfo(`[Dev/Demo] S3 endpoint unreachable (${(err as Error).message}) — falling back to local storage (/tmp/hovod/storage)`);
  }
}

// Internal client for server-side operations (uses Docker-internal endpoint)
export const s3Client: S3Client = new Proxy({} as S3Client, {
  get(_target, prop, receiver) {
    const target = !usingMockS3 && realS3Client ? realS3Client : mockS3Client;
    const val = Reflect.get(target as object, prop, receiver);
    return typeof val === 'function' ? val.bind(target) : val;
  },
});

// Public client for generating presigned URLs the browser can reach
export const s3PublicClient: S3Client = new Proxy({} as S3Client, {
  get(_target, prop, receiver) {
    const target = !usingMockS3 && realS3PublicClient ? realS3PublicClient : mockS3Client;
    const val = Reflect.get(target as object, prop, receiver);
    return typeof val === 'function' ? val.bind(target) : val;
  },
});

/** Generate a presigned URL (or local storage upload/download URL when S3 is mocked). */
export async function getPresignedUrl(
  client: S3Client,
  command: PutObjectCommand | UploadPartCommand | GetObjectCommand,
  options: { expiresIn: number },
): Promise<string> {
  if (!usingMockS3) {
    return getSignedUrl(client, command as Parameters<typeof getSignedUrl>[1], options);
  }
  if (command instanceof PutObjectCommand) {
    return `/local-storage-upload/${command.input.Key}`;
  }
  if (command instanceof UploadPartCommand) {
    return `/local-storage-upload/${command.input.Key}?uploadId=${encodeURIComponent(command.input.UploadId!)}&partNumber=${command.input.PartNumber}`;
  }
  const disposition = command.input.ResponseContentDisposition;
  return `/local-storage/${command.input.Key}${disposition ? `?disposition=${encodeURIComponent(disposition)}` : ''}`;
}

/**
 * Auto-configure S3 bucket CORS on startup.
 * Idempotent — safe to call on every boot.
 * Public read is handled via ACL when `S3_PUBLIC_ACL=true`, or bucket policy when `false`.
 */
export async function configureBucket(): Promise<void> {
  if (usingMockS3) return;
  await s3Client.send(new PutBucketCorsCommand({
    Bucket: env.S3_BUCKET,
    CORSConfiguration: {
      CORSRules: [{
        AllowedOrigins: ['*'],
        AllowedMethods: ['GET', 'HEAD', 'PUT'],
        AllowedHeaders: ['*'],
        ExposeHeaders: ['ETag'],
        MaxAgeSeconds: 86400,
      }],
    },
  }));
}
