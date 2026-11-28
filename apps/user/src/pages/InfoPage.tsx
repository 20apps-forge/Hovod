import { Link } from 'react-router-dom';
import { Badge, Button, Card, Divider } from '../components/ui/index.js';

export type InfoSectionKey = 'about' | 'press' | 'terms' | 'privacy' | 'contact';

export interface InfoPageProps {
  section: InfoSectionKey;
}

interface InfoContent {
  badge: string;
  title: string;
  paragraphs: string[];
  details: Array<{ label: string; value: string }>;
}

const INFO_SECTIONS: Record<InfoSectionKey, InfoContent> = {
  about: {
    badge: 'Platform',
    title: 'About StreamDock',
    paragraphs: [
      'StreamDock is a self-hosted adaptive video portal built for fast HLS playback, organized channel browsing, and clean distraction-free viewing across desktop and mobile devices.',
      'All public streams, transcripts, chapters, and viewer controls are served directly from your StreamDock instance without third-party tracking scripts.',
    ],
    details: [
      { label: 'Streaming', value: 'Adaptive HLS (up to 4K)' },
      { label: 'Accessibility', value: 'Subtitles, transcripts, chapters' },
      { label: 'Offline Support', value: 'Installable PWA with app shell cache' },
    ],
  },
  press: {
    badge: 'Media',
    title: 'Press & Media Kit',
    paragraphs: [
      'Use official StreamDock brand names and portal assets when referencing public channels, embedded players, or self-hosted deployments.',
      'For high-resolution branding inquiries or operator verification, contact the platform administrator listed below.',
    ],
    details: [
      { label: 'Brand Name', value: 'StreamDock' },
      { label: 'Primary Font', value: 'Segoe UI' },
      { label: 'Formats', value: 'HLS (.m3u8) & downloadable MP4 when enabled' },
    ],
  },
  terms: {
    badge: 'Legal',
    title: 'Terms of Service',
    paragraphs: [
      'Access to videos on this StreamDock instance is governed by the publisher visibility rules configured by each channel owner (Public, Unlisted, or Private).',
      'Downloading, redistributing, or embedding streams is permitted only where explicitly enabled by the content owner on the video watch page.',
    ],
    details: [
      { label: 'Visibility Modes', value: 'Public, Unlisted, Private' },
      { label: 'Downloads', value: 'Subject to per-video owner permissions' },
      { label: 'Comments & Reactions', value: 'Subject to moderation and channel controls' },
    ],
  },
  privacy: {
    badge: 'Privacy',
    title: 'Privacy Policy',
    paragraphs: [
      'StreamDock stores playback session state, Watch Later lists, and theme preferences locally in your browser unless you sign in to manage an organization account.',
      'Viewer reactions and comments are recorded strictly for the video you interact with. No external advertising networks or cross-site trackers are loaded.',
    ],
    details: [
      { label: 'Local Storage', value: 'Theme, playback history, saved lists' },
      { label: 'Session Cookies', value: 'HttpOnly session authentication for signed-in accounts' },
      { label: 'Third-Party Trackers', value: 'None' },
    ],
  },
  contact: {
    badge: 'Support',
    title: 'Contact & Support',
    paragraphs: [
      'Need help with playback, account permissions, or a published video? Reach out to your instance administrator or open account settings to manage your profile.',
    ],
    details: [
      { label: 'Account Portal', value: 'Sign in or switch roles from the header menu' },
      { label: 'Preferences', value: 'Manage theme, offline install, and saved lists in Settings' },
    ],
  },
};

const QUICK_LINKS: Array<{ key: InfoSectionKey; label: string; href: string }> = [
  { key: 'about', label: 'About', href: '/about' },
  { key: 'press', label: 'Press', href: '/press' },
  { key: 'terms', label: 'Terms', href: '/terms' },
  { key: 'privacy', label: 'Privacy', href: '/privacy' },
  { key: 'contact', label: 'Contact', href: '/contact' },
];

export function InfoPage({ section }: InfoPageProps) {
  const content = INFO_SECTIONS[section];

  return (
    <div className="max-w-2xl space-y-3" data-testid={`info-page-${section}`}>
      <Card className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-base font-medium text-[var(--sd-text)]">{content.title}</h1>
          <Badge variant="neutral">{content.badge}</Badge>
        </div>
        <Link to="/">
          <Button variant="secondary" size="sm">
            Back to Home
          </Button>
        </Link>
      </Card>

      <Card className="space-y-3">
        <div className="space-y-2.5 text-sm leading-relaxed text-[var(--sd-text-muted)]">
          {content.paragraphs.map((p, idx) => (
            <p key={idx}>{p}</p>
          ))}
        </div>

        <Divider />

        <dl className="space-y-2 text-xs">
          {content.details.map((row) => (
            <div key={row.label} className="flex flex-wrap items-baseline justify-between gap-2">
              <dt className="text-[var(--sd-text-subtle)]">{row.label}</dt>
              <dd className="font-medium text-[var(--sd-text)]">{row.value}</dd>
            </div>
          ))}
        </dl>

        <Divider />

        <div className="flex flex-wrap items-center gap-1.5">
          {QUICK_LINKS.map((item) => (
            <Link key={item.key} to={item.href}>
              <Button variant="secondary" size="sm" active={item.key === section}>
                {item.label}
              </Button>
            </Link>
          ))}
          <Link to="/settings">
            <Button variant="ghost" size="sm">
              Settings
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
