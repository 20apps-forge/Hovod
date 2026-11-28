import { eq } from 'drizzle-orm';
import { assets, organizations, renditions, ASSET_STATUS, ASSET_VISIBILITY } from '@hovod/db';
import { db, isMockDb } from '../db.js';
import { isDemoAuth, isProduction } from '../env.js';

export interface DemoCatalogMeta {
  demoSeed: boolean;
  channelName: string;
  durationLabel: string;
  qualityLabel: '4K' | 'HD';
  views: number;
  rating: number;
  timeAgoLabel: string;
  tags: string[];
  price: number;
  paid: boolean;
  externalThumbnailUrl: string;
  externalStreamUrl: string;
}

const DEMO_STREAMS = [
  '/demo-stream.webm',
] as const;

type RawDemoVideo = readonly [
  title: string,
  channel: string,
  durationLabel: string,
  durationSec: number,
  qualityLabel: '4K' | 'HD',
  views: number,
  rating: number,
  timeAgoLabel: string,
  tags: readonly string[],
  price: number,
];

/**
 * Exact 30-video catalog from StreamDock_UI.html (`RAW`).
 */
export const DEMO_RAW_VIDEOS: readonly RawDemoVideo[] = [
  ['Neon Nights: A Cinematic City Walk', 'PixelDrift', '12:45', 765, '4K', 1240000, 96, '2 days ago', ['Featured', 'Music'], 0],
  ['Deep Focus — 3 Hour Lo-Fi Study Session', 'ChillWave', '2:58:12', 10692, 'HD', 3400000, 98, '1 week ago', ['Music', 'Popular'], 0],
  ['The Physics of a Perfect Free Kick', 'SportLab', '8:21', 501, '4K', 890000, 94, '3 days ago', ['Sports', 'Featured'], 4.99],
  ['Building a PC in 2025 — The Full Guide', 'TechNova', '18:04', 1084, 'HD', 2100000, 92, '5 days ago', ['Tech', 'Popular'], 0],
  ['Speedrun: Any% World Record Attempt', 'GlitchLine', '24:11', 1451, 'HD', 640000, 89, '1 day ago', ['Gaming', 'Newest'], 0],
  ['Street Food Tour: Osaka at Midnight', 'NomadBites', '15:32', 932, '4K', 1750000, 97, '4 days ago', ['Food', 'Featured'], 6.99],
  ['How Synthesizers Actually Work', 'Waveform', '11:07', 667, 'HD', 420000, 93, '6 days ago', ['Tech', 'Music'], 0],
  ['Drone Flight Over the Dolomites', 'SkyFrame', '6:48', 408, '4K', 980000, 95, '2 weeks ago', ['Travel', 'Featured'], 4.99],
  ['Ranking Every Zelda Dungeon', 'QuestLog', '32:19', 1939, 'HD', 1500000, 91, '1 week ago', ['Gaming'], 0],
  ['Minimal Desk Setup Tour 2025', 'DeskCraft', '9:54', 594, '4K', 720000, 90, '3 days ago', ['Tech', 'Featured'], 0],
  ['The Rise and Fall of Arcades', 'RetroPulse', '21:38', 1298, 'HD', 1100000, 94, '2 weeks ago', ['Gaming', 'Featured'], 2.99],
  ['60 Seconds of Pure Adrenaline', 'ThrillSeek', '1:02', 62, '4K', 560000, 88, '5 hours ago', ['Sports', 'Newest'], 0],
  ['Cooking Ramen From Scratch', 'KitchenLab', '14:26', 866, 'HD', 2300000, 96, '1 week ago', ['Food', 'Popular'], 0],
  ['Ambient Rain for Deep Sleep', 'CalmRoom', '8:00:00', 28800, 'HD', 5600000, 99, '3 weeks ago', ['Music', 'Popular'], 0],
  ['Anatomy of a Film Score', 'ScoreCraft', '17:12', 1032, 'HD', 380000, 95, '4 days ago', ['Music', 'Featured'], 3.99],
  ['Cheap vs Expensive Headphones', 'AudioGeek', '13:47', 827, '4K', 1450000, 92, '6 days ago', ['Tech'], 0],
  ['Mountain Biking a Volcano Ridge', 'TrailBlaze', '10:33', 633, '4K', 690000, 93, '2 days ago', ['Sports', 'Newest'], 0],
  ['The Art of Pixel Art Animation', 'BitBrush', '16:05', 965, 'HD', 310000, 97, '1 week ago', ['Gaming', 'Featured'], 4.99],
  ['Inside a $2M Recording Studio', 'StudioTour', '12:18', 738, '4K', 870000, 91, '5 days ago', ['Music', 'Tech'], 7.99],
  ['Every Mario Kart Track Ranked', 'QuestLog', '27:44', 1664, 'HD', 1900000, 90, '2 weeks ago', ['Gaming', 'Popular'], 0],
  ['30 Second Science: Why Ice Floats', 'QuickLearn', '0:34', 34, 'HD', 240000, 87, '8 hours ago', ['Science', 'Newest'], 0],
  ["Aerial Tour of Iceland's Highlands", 'SkyFrame', '9:21', 561, '4K', 1120000, 96, '1 week ago', ['Travel', 'Featured'], 5.99],
  ['Mechanical Keyboards Explained', 'KeySpace', '19:58', 1198, 'HD', 530000, 94, '4 days ago', ['Tech'], 0],
  ['Late Night Jazz Trio — Live Session', 'BlueNote', '42:10', 2530, 'HD', 780000, 98, '3 weeks ago', ['Music', 'Featured'], 0],
  ['Shoot Cinematic Video on a Phone', 'FrameGuide', '15:49', 949, '4K', 1650000, 95, '3 days ago', ['Tech', 'Featured', 'Newest'], 9.99],
  ['24 Hours in the Desert', 'WildPath', '22:31', 1351, 'HD', 2100000, 89, '1 week ago', ['Travel', 'Popular'], 0],
  ['The History of Hip-Hop in 10 Minutes', 'BeatArchive', '10:02', 602, 'HD', 950000, 93, '2 weeks ago', ['Music'], 0],
  ['Satisfying Hydraulic Press Compilation', 'CrushIt', '7:19', 439, 'HD', 3300000, 85, '6 days ago', ['Science', 'Popular'], 0],
  ['Sunrise Timelapse Over Tokyo', 'SkyFrame', '3:12', 192, '4K', 640000, 97, '4 days ago', ['Travel', 'Featured'], 3.99],
  ['Chess Openings Explained Fast', 'GambitLab', '8:44', 524, 'HD', 460000, 92, '5 days ago', ['Education'], 0],
] as const;

export const REFERENCE_CATEGORIES = [
  'All',
  'Newest',
  'Popular',
  '4K',
  'Short',
  'Free',
  'Paid',
  'Featured',
  'Music',
  'Gaming',
  'Tech',
  'Sports',
  'Travel',
  'Food',
  'Science',
  'Education',
] as const;

export function extractDemoCatalogMeta(raw: unknown): Partial<DemoCatalogMeta> {
  if (!isDemoAuth || isProduction) return {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as Partial<DemoCatalogMeta>;
}

/**
 * Seeds the 30 reference videos from StreamDock_UI.html into the dev/demo catalog
 * when running in mock-db / demo mode and no public videos exist yet.
 * Strictly disabled in production mode.
 */
export async function ensureDemoCatalogSeeded(): Promise<void> {
  if (!isDemoAuth || isProduction || !isMockDb()) return;

  const existingAssets = await db
    .select({ id: assets.id })
    .from(assets)
    .where(eq(assets.status, ASSET_STATUS.READY))
    .limit(1);

  if (existingAssets.length > 0) return;

  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .limit(1);

  const orgId = org?.id ?? 'default-org';
  const baseTimeMs = Date.now() - DEMO_RAW_VIDEOS.length * 60_000;

  for (let i = 0; i < DEMO_RAW_VIDEOS.length; i += 1) {
    const row = DEMO_RAW_VIDEOS[i]!;
    const [title, channelName, durationLabel, durationSec, qualityLabel, views, rating, timeAgoLabel, rawTags, price] = row;
    const index = i + 1;
    const assetId = `demo-asset-${String(index).padStart(2, '0')}`;
    const playbackId = `sd-video-${index}`;
    const tags = [...rawTags];
    const primaryCategory =
      tags.find((t) => !['Featured', 'Newest', 'Popular'].includes(t)) ?? tags[0] ?? 'Featured';
    const externalThumbnailUrl = `https://picsum.photos/seed/tubex${index}/640/360`;
    const externalStreamUrl = DEMO_STREAMS[i % DEMO_STREAMS.length]!;
    const createdAt = new Date(baseTimeMs + (DEMO_RAW_VIDEOS.length - i) * 60_000);

    const metadata: DemoCatalogMeta = {
      demoSeed: true,
      channelName,
      durationLabel,
      qualityLabel,
      views,
      rating,
      timeAgoLabel,
      tags,
      price,
      paid: price > 0,
      externalThumbnailUrl,
      externalStreamUrl,
    };

    await db.insert(assets).values({
      id: assetId,
      orgId,
      status: ASSET_STATUS.READY,
      visibility: ASSET_VISIBILITY.PUBLIC,
      category: primaryCategory,
      priceCents: Math.round(price * 100),
      currency: 'usd',
      tags,
      sourceType: 'url',
      sourceUrl: externalStreamUrl,
      title,
      playbackId,
      metadata,
      description: `${title} by ${channelName}. Streamed in ${qualityLabel} on StreamDock.`,
      publicSettings: {
        allowDownload: true,
        showTranscript: true,
        showChapters: true,
        showComments: true,
      },
      durationSec,
      storageBytes: durationSec * 250_000,
      createdAt,
      updatedAt: createdAt,
    });

    const is4k = qualityLabel === '4K';
    await db.insert(renditions).values({
      id: `demo-rend-${String(index).padStart(2, '0')}`,
      assetId,
      quality: is4k ? '2160p' : '1080p',
      width: is4k ? 3840 : 1920,
      height: is4k ? 2160 : 1080,
      bitrateKbps: is4k ? 14000 : 5200,
      fileSizeBytes: durationSec * 200_000,
      codec: 'h264',
      playlistPath: externalStreamUrl,
      createdAt,
    });
  }
}
