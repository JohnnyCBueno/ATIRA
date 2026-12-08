import {
  ActivityPurpose,
  ClassificationProvenance,
  DigitalActivityCategory,
  DigitalActivityRule,
} from '../domain/types';

export interface DigitalClassification {
  applicationId: string;
  applicationName: string;
  category: DigitalActivityCategory;
  purpose: ActivityPurpose;
  confidence: number;
  provenance: ClassificationProvenance;
  excluded: boolean;
}

const categoryDefaults: { category: DigitalActivityCategory; purpose: ActivityPurpose; confidence: number; applications: string[] }[] = [
  {
    category: 'creation',
    purpose: 'work',
    confidence: 0.78,
    applications: [
      'code', 'cursor', 'antigravity', 'windsurf', 'devenv', 'rider64', 'webstorm64',
      'pycharm64', 'idea64', 'goland64', 'clion64', 'xcode', 'androidstudio',
      'excel', 'winword', 'powerpnt', 'figma', 'photoshop', 'illustrator',
      'premiere', 'afterfx', 'lightroom', 'davinci', 'resolve', 'blender',
      'autocad', 'notion', 'obsidian', 'linear', 'powershell', 'pwsh', 'cmd',
      'windowsterminal', 'wt', 'iterm2', 'warp', 'postman', 'insomnia', 'docker',
    ],
  },
  {
    category: 'communication',
    purpose: 'unknown',
    confidence: 0.45,
    applications: ['teams', 'ms-teams', 'slack', 'zoom', 'outlook', 'olk', 'thunderbird', 'webex', 'discord', 'whatsapp', 'telegram', 'signal', 'messenger'],
  },
  {
    category: 'learning',
    purpose: 'learning',
    confidence: 0.76,
    applications: ['anki', 'kindle', 'duolingo', 'readwise', 'zotero', 'mendeley'],
  },
  {
    category: 'entertainment',
    purpose: 'personal',
    confidence: 0.68,
    applications: ['spotify', 'applemusic', 'vlc', 'steam', 'steamwebhelper', 'epicgameslauncher', 'leagueoflegends', 'leagueclient', 'cs2', 'fortniteclient', 'minecraft', 'valorant', 'battlenet', 'xboxapp', 'netflix', 'twitch', 'instagram', 'tiktok', 'youtube'],
  },
  {
    category: 'browser',
    purpose: 'unknown',
    confidence: 0.35,
    applications: ['chrome', 'msedge', 'firefox', 'brave', 'opera', 'safari', 'arc', 'vivaldi'],
  },
];

const ignoredApplications = new Set(['atira', 'electron', 'searchhost', 'lockapp', 'shellexperiencehost', 'startmenuexperiencehost', 'applicationframehost']);

interface DomainSpec {
  name: string;
  category: DigitalActivityCategory;
  purpose: ActivityPurpose;
  confidence: number;
}

/**
 * Transient authentication, consent, and SSO redirect domains are browser plumbing
 * rather than meaningful human activity. Excluded by default unless a user rule overrides.
 */
const AUTH_AND_NOISE_EXACT = new Set([
  'accounts.google.com',
  'consent.google.com',
  'ogs.google.com',
  'myaccount.google.com',
  'consent.youtube.com',
  'login.microsoftonline.com',
  'login.live.com',
  'account.live.com',
  'appleid.apple.com',
  'idmsa.apple.com',
  'signin.aws.amazon.com',
  'auth.atlassian.com',
  'id.atlassian.com',
  'login.yahoo.com',
  'auth.openai.com',
  'identity.getpostman.com',
]);

const AUTH_AND_NOISE_SUFFIXES = [
  '.auth0.com',
  '.okta.com',
  '.oktapreview.com',
  '.onelogin.com',
  '.duosecurity.com',
];

const AUTH_AND_NOISE_PREFIXES = ['sso.', 'oauth.', 'auth.', 'signin.', 'login.'];

export function isBrowserNoiseDomain(domain: string): boolean {
  const normalized = normalizeDigitalDomain(domain);
  if (!normalized) return true;
  if (AUTH_AND_NOISE_EXACT.has(normalized)) return true;
  if (AUTH_AND_NOISE_SUFFIXES.some((suffix) => normalized.endsWith(suffix))) return true;
  if (AUTH_AND_NOISE_PREFIXES.some((prefix) => normalized.startsWith(prefix)) && !KNOWN_EXACT_DOMAINS[normalized]) return true;
  return false;
}

/**
 * Exact hostname matches for well-known everyday sites & web apps.
 * Unfamiliar domains fall through untouched and display as their clean bare domain.
 */
const KNOWN_EXACT_DOMAINS: Record<string, DomainSpec> = {
  // Video, Audio & Streaming
  'youtube.com': { name: 'YouTube', category: 'browser', purpose: 'unknown', confidence: 0.45 },
  'music.youtube.com': { name: 'YouTube Music', category: 'entertainment', purpose: 'personal', confidence: 0.72 },
  'studio.youtube.com': { name: 'YouTube Studio', category: 'creation', purpose: 'unknown', confidence: 0.65 },
  'netflix.com': { name: 'Netflix', category: 'entertainment', purpose: 'personal', confidence: 0.78 },
  'spotify.com': { name: 'Spotify', category: 'entertainment', purpose: 'personal', confidence: 0.75 },
  'open.spotify.com': { name: 'Spotify', category: 'entertainment', purpose: 'personal', confidence: 0.75 },
  'twitch.tv': { name: 'Twitch', category: 'entertainment', purpose: 'personal', confidence: 0.76 },
  'disneyplus.com': { name: 'Disney+', category: 'entertainment', purpose: 'personal', confidence: 0.78 },
  'primevideo.com': { name: 'Prime Video', category: 'entertainment', purpose: 'personal', confidence: 0.78 },
  'hulu.com': { name: 'Hulu', category: 'entertainment', purpose: 'personal', confidence: 0.78 },
  'max.com': { name: 'Max', category: 'entertainment', purpose: 'personal', confidence: 0.76 },
  'tv.apple.com': { name: 'Apple TV+', category: 'entertainment', purpose: 'personal', confidence: 0.76 },
  'music.apple.com': { name: 'Apple Music', category: 'entertainment', purpose: 'personal', confidence: 0.75 },
  'soundcloud.com': { name: 'SoundCloud', category: 'entertainment', purpose: 'personal', confidence: 0.72 },
  'vimeo.com': { name: 'Vimeo', category: 'entertainment', purpose: 'unknown', confidence: 0.55 },
  'crunchyroll.com': { name: 'Crunchyroll', category: 'entertainment', purpose: 'personal', confidence: 0.76 },
  'audible.com': { name: 'Audible', category: 'learning', purpose: 'personal', confidence: 0.68 },
  'audible.co.uk': { name: 'Audible', category: 'learning', purpose: 'personal', confidence: 0.68 },
  'channel4.com': { name: 'Channel 4', category: 'entertainment', purpose: 'personal', confidence: 0.74 },
  'itv.com': { name: 'ITVX', category: 'entertainment', purpose: 'personal', confidence: 0.74 },

  // Social & Community
  'x.com': { name: 'X', category: 'entertainment', purpose: 'personal', confidence: 0.62 },
  'twitter.com': { name: 'X', category: 'entertainment', purpose: 'personal', confidence: 0.62 },
  'instagram.com': { name: 'Instagram', category: 'entertainment', purpose: 'personal', confidence: 0.74 },
  'tiktok.com': { name: 'TikTok', category: 'entertainment', purpose: 'personal', confidence: 0.78 },
  'reddit.com': { name: 'Reddit', category: 'browser', purpose: 'unknown', confidence: 0.5 },
  'linkedin.com': { name: 'LinkedIn', category: 'communication', purpose: 'unknown', confidence: 0.55 },
  'facebook.com': { name: 'Facebook', category: 'entertainment', purpose: 'personal', confidence: 0.72 },
  'threads.net': { name: 'Threads', category: 'entertainment', purpose: 'personal', confidence: 0.7 },
  'bsky.app': { name: 'Bluesky', category: 'entertainment', purpose: 'personal', confidence: 0.65 },
  'pinterest.com': { name: 'Pinterest', category: 'entertainment', purpose: 'personal', confidence: 0.68 },
  'pinterest.co.uk': { name: 'Pinterest', category: 'entertainment', purpose: 'personal', confidence: 0.68 },
  'snapchat.com': { name: 'Snapchat', category: 'communication', purpose: 'personal', confidence: 0.72 },
  'tumblr.com': { name: 'Tumblr', category: 'entertainment', purpose: 'personal', confidence: 0.68 },
  'substack.com': { name: 'Substack', category: 'learning', purpose: 'unknown', confidence: 0.6 },
  'medium.com': { name: 'Medium', category: 'learning', purpose: 'unknown', confidence: 0.58 },
  'news.ycombinator.com': { name: 'Hacker News', category: 'learning', purpose: 'unknown', confidence: 0.58 },
  'quora.com': { name: 'Quora', category: 'learning', purpose: 'unknown', confidence: 0.52 },
  'producthunt.com': { name: 'Product Hunt', category: 'learning', purpose: 'unknown', confidence: 0.58 },

  // AI Assistants
  'chatgpt.com': { name: 'ChatGPT', category: 'ai_assistance', purpose: 'unknown', confidence: 0.5 },
  'chat.openai.com': { name: 'ChatGPT', category: 'ai_assistance', purpose: 'unknown', confidence: 0.5 },
  'platform.openai.com': { name: 'OpenAI Platform', category: 'creation', purpose: 'work', confidence: 0.7 },
  'openai.com': { name: 'OpenAI', category: 'ai_assistance', purpose: 'unknown', confidence: 0.5 },
  'gemini.google.com': { name: 'Gemini', category: 'ai_assistance', purpose: 'unknown', confidence: 0.5 },
  'aistudio.google.com': { name: 'Google AI Studio', category: 'creation', purpose: 'work', confidence: 0.72 },
  'claude.ai': { name: 'Claude', category: 'ai_assistance', purpose: 'unknown', confidence: 0.5 },
  'console.anthropic.com': { name: 'Anthropic Console', category: 'creation', purpose: 'work', confidence: 0.72 },
  'anthropic.com': { name: 'Anthropic', category: 'ai_assistance', purpose: 'unknown', confidence: 0.5 },
  'perplexity.ai': { name: 'Perplexity', category: 'ai_assistance', purpose: 'unknown', confidence: 0.55 },
  'grok.com': { name: 'Grok', category: 'ai_assistance', purpose: 'unknown', confidence: 0.5 },
  'copilot.microsoft.com': { name: 'Microsoft Copilot', category: 'ai_assistance', purpose: 'unknown', confidence: 0.5 },
  'poe.com': { name: 'Poe', category: 'ai_assistance', purpose: 'unknown', confidence: 0.5 },
  'chat.deepseek.com': { name: 'DeepSeek', category: 'ai_assistance', purpose: 'unknown', confidence: 0.5 },
  'midjourney.com': { name: 'Midjourney', category: 'creation', purpose: 'unknown', confidence: 0.62 },
  'notebooklm.google.com': { name: 'NotebookLM', category: 'learning', purpose: 'learning', confidence: 0.7 },

  // Google Workspace & Search
  'google.com': { name: 'Google Search', category: 'browser', purpose: 'unknown', confidence: 0.45 },
  'mail.google.com': { name: 'Gmail', category: 'communication', purpose: 'unknown', confidence: 0.58 },
  'docs.google.com': { name: 'Google Docs', category: 'creation', purpose: 'unknown', confidence: 0.62 },
  'sheets.google.com': { name: 'Google Sheets', category: 'creation', purpose: 'unknown', confidence: 0.62 },
  'slides.google.com': { name: 'Google Slides', category: 'creation', purpose: 'unknown', confidence: 0.62 },
  'drive.google.com': { name: 'Google Drive', category: 'creation', purpose: 'unknown', confidence: 0.56 },
  'calendar.google.com': { name: 'Google Calendar', category: 'other', purpose: 'unknown', confidence: 0.5 },
  'meet.google.com': { name: 'Google Meet', category: 'communication', purpose: 'unknown', confidence: 0.62 },
  'maps.google.com': { name: 'Google Maps', category: 'other', purpose: 'unknown', confidence: 0.55 },
  'photos.google.com': { name: 'Google Photos', category: 'other', purpose: 'personal', confidence: 0.65 },
  'keep.google.com': { name: 'Google Keep', category: 'creation', purpose: 'unknown', confidence: 0.56 },
  'translate.google.com': { name: 'Google Translate', category: 'learning', purpose: 'unknown', confidence: 0.6 },
  'scholar.google.com': { name: 'Google Scholar', category: 'learning', purpose: 'learning', confidence: 0.78 },
  'console.cloud.google.com': { name: 'Google Cloud', category: 'creation', purpose: 'work', confidence: 0.74 },
  'analytics.google.com': { name: 'Google Analytics', category: 'creation', purpose: 'work', confidence: 0.72 },
  'console.firebase.google.com': { name: 'Firebase', category: 'creation', purpose: 'work', confidence: 0.74 },

  // Communication & Messaging
  'whatsapp.com': { name: 'WhatsApp', category: 'communication', purpose: 'unknown', confidence: 0.62 },
  'web.whatsapp.com': { name: 'WhatsApp', category: 'communication', purpose: 'unknown', confidence: 0.62 },
  'discord.com': { name: 'Discord', category: 'communication', purpose: 'unknown', confidence: 0.58 },
  'slack.com': { name: 'Slack', category: 'communication', purpose: 'work', confidence: 0.72 },
  'teams.microsoft.com': { name: 'Microsoft Teams', category: 'communication', purpose: 'work', confidence: 0.72 },
  'outlook.com': { name: 'Outlook', category: 'communication', purpose: 'unknown', confidence: 0.58 },
  'outlook.live.com': { name: 'Outlook', category: 'communication', purpose: 'unknown', confidence: 0.58 },
  'outlook.office.com': { name: 'Outlook', category: 'communication', purpose: 'work', confidence: 0.7 },
  'outlook.office365.com': { name: 'Outlook', category: 'communication', purpose: 'work', confidence: 0.7 },
  'zoom.us': { name: 'Zoom', category: 'communication', purpose: 'unknown', confidence: 0.6 },
  'messenger.com': { name: 'Messenger', category: 'communication', purpose: 'personal', confidence: 0.7 },
  'telegram.org': { name: 'Telegram', category: 'communication', purpose: 'unknown', confidence: 0.6 },
  'web.telegram.org': { name: 'Telegram', category: 'communication', purpose: 'unknown', confidence: 0.6 },
  'mail.proton.me': { name: 'Proton Mail', category: 'communication', purpose: 'unknown', confidence: 0.62 },
  'proton.me': { name: 'Proton', category: 'communication', purpose: 'unknown', confidence: 0.6 },
  'mail.yahoo.com': { name: 'Yahoo Mail', category: 'communication', purpose: 'unknown', confidence: 0.58 },
  'icloud.com': { name: 'iCloud', category: 'other', purpose: 'personal', confidence: 0.6 },

  // Creation, Design, Productivity & Engineering
  'github.com': { name: 'GitHub', category: 'creation', purpose: 'unknown', confidence: 0.65 },
  'gist.github.com': { name: 'GitHub', category: 'creation', purpose: 'unknown', confidence: 0.65 },
  'gitlab.com': { name: 'GitLab', category: 'creation', purpose: 'work', confidence: 0.72 },
  'bitbucket.org': { name: 'Bitbucket', category: 'creation', purpose: 'work', confidence: 0.72 },
  'figma.com': { name: 'Figma', category: 'creation', purpose: 'unknown', confidence: 0.65 },
  'canva.com': { name: 'Canva', category: 'creation', purpose: 'unknown', confidence: 0.62 },
  'notion.so': { name: 'Notion', category: 'creation', purpose: 'unknown', confidence: 0.62 },
  'notion.site': { name: 'Notion', category: 'creation', purpose: 'unknown', confidence: 0.62 },
  'linear.app': { name: 'Linear', category: 'creation', purpose: 'work', confidence: 0.76 },
  'miro.com': { name: 'Miro', category: 'creation', purpose: 'work', confidence: 0.7 },
  'trello.com': { name: 'Trello', category: 'creation', purpose: 'unknown', confidence: 0.62 },
  'asana.com': { name: 'Asana', category: 'creation', purpose: 'work', confidence: 0.72 },
  'clickup.com': { name: 'ClickUp', category: 'creation', purpose: 'work', confidence: 0.72 },
  'airtable.com': { name: 'Airtable', category: 'creation', purpose: 'work', confidence: 0.7 },
  'monday.com': { name: 'Monday.com', category: 'creation', purpose: 'work', confidence: 0.72 },
  'dropbox.com': { name: 'Dropbox', category: 'creation', purpose: 'unknown', confidence: 0.55 },
  'onedrive.live.com': { name: 'OneDrive', category: 'creation', purpose: 'unknown', confidence: 0.55 },
  'office.com': { name: 'Microsoft 365', category: 'creation', purpose: 'work', confidence: 0.68 },
  'sharepoint.com': { name: 'SharePoint', category: 'creation', purpose: 'work', confidence: 0.7 },
  'vercel.com': { name: 'Vercel', category: 'creation', purpose: 'work', confidence: 0.74 },
  'netlify.com': { name: 'Netlify', category: 'creation', purpose: 'work', confidence: 0.74 },
  'supabase.com': { name: 'Supabase', category: 'creation', purpose: 'work', confidence: 0.74 },
  'cloudflare.com': { name: 'Cloudflare', category: 'creation', purpose: 'work', confidence: 0.74 },
  'dash.cloudflare.com': { name: 'Cloudflare', category: 'creation', purpose: 'work', confidence: 0.74 },
  'aws.amazon.com': { name: 'AWS', category: 'creation', purpose: 'work', confidence: 0.75 },
  'portal.azure.com': { name: 'Azure', category: 'creation', purpose: 'work', confidence: 0.75 },
  'stripe.com': { name: 'Stripe', category: 'creation', purpose: 'work', confidence: 0.72 },
  'dashboard.stripe.com': { name: 'Stripe', category: 'creation', purpose: 'work', confidence: 0.74 },
  'expo.dev': { name: 'Expo', category: 'creation', purpose: 'work', confidence: 0.75 },
  'docs.expo.dev': { name: 'Expo Docs', category: 'learning', purpose: 'work', confidence: 0.76 },
  'stackoverflow.com': { name: 'Stack Overflow', category: 'learning', purpose: 'work', confidence: 0.72 },
  'developer.mozilla.org': { name: 'MDN Web Docs', category: 'learning', purpose: 'work', confidence: 0.75 },
  'learn.microsoft.com': { name: 'Microsoft Learn', category: 'learning', purpose: 'work', confidence: 0.72 },
  'developer.apple.com': { name: 'Apple Developer', category: 'learning', purpose: 'work', confidence: 0.75 },
  'appstoreconnect.apple.com': { name: 'App Store Connect', category: 'creation', purpose: 'work', confidence: 0.78 },
  'npmjs.com': { name: 'npm', category: 'creation', purpose: 'work', confidence: 0.74 },
  'codepen.io': { name: 'CodePen', category: 'creation', purpose: 'work', confidence: 0.7 },
  'replit.com': { name: 'Replit', category: 'creation', purpose: 'work', confidence: 0.72 },
  'huggingface.co': { name: 'Hugging Face', category: 'learning', purpose: 'work', confidence: 0.72 },
  'dribbble.com': { name: 'Dribbble', category: 'creation', purpose: 'unknown', confidence: 0.6 },
  'behance.net': { name: 'Behance', category: 'creation', purpose: 'unknown', confidence: 0.6 },
  'loom.com': { name: 'Loom', category: 'communication', purpose: 'work', confidence: 0.7 },
  'calendly.com': { name: 'Calendly', category: 'communication', purpose: 'work', confidence: 0.65 },
  'typeform.com': { name: 'Typeform', category: 'creation', purpose: 'unknown', confidence: 0.6 },
  'webflow.com': { name: 'Webflow', category: 'creation', purpose: 'work', confidence: 0.72 },
  'framer.com': { name: 'Framer', category: 'creation', purpose: 'work', confidence: 0.72 },
  'shopify.com': { name: 'Shopify', category: 'creation', purpose: 'work', confidence: 0.7 },

  // Knowledge & Learning
  'wikipedia.org': { name: 'Wikipedia', category: 'learning', purpose: 'learning', confidence: 0.72 },
  'coursera.org': { name: 'Coursera', category: 'learning', purpose: 'learning', confidence: 0.78 },
  'udemy.com': { name: 'Udemy', category: 'learning', purpose: 'learning', confidence: 0.78 },
  'khanacademy.org': { name: 'Khan Academy', category: 'learning', purpose: 'learning', confidence: 0.8 },
  'duolingo.com': { name: 'Duolingo', category: 'learning', purpose: 'learning', confidence: 0.78 },
  'brilliant.org': { name: 'Brilliant', category: 'learning', purpose: 'learning', confidence: 0.78 },
  'quizlet.com': { name: 'Quizlet', category: 'learning', purpose: 'learning', confidence: 0.76 },
  'arxiv.org': { name: 'arXiv', category: 'learning', purpose: 'learning', confidence: 0.78 },
  'goodreads.com': { name: 'Goodreads', category: 'learning', purpose: 'personal', confidence: 0.65 },
  'duckduckgo.com': { name: 'DuckDuckGo', category: 'browser', purpose: 'unknown', confidence: 0.45 },
  'bing.com': { name: 'Bing', category: 'browser', purpose: 'unknown', confidence: 0.45 },

  // News & Publications
  'bbc.co.uk': { name: 'BBC', category: 'learning', purpose: 'personal', confidence: 0.62 },
  'bbc.com': { name: 'BBC', category: 'learning', purpose: 'personal', confidence: 0.62 },
  'theguardian.com': { name: 'The Guardian', category: 'learning', purpose: 'personal', confidence: 0.62 },
  'nytimes.com': { name: 'New York Times', category: 'learning', purpose: 'personal', confidence: 0.62 },
  'ft.com': { name: 'Financial Times', category: 'learning', purpose: 'unknown', confidence: 0.62 },
  'bloomberg.com': { name: 'Bloomberg', category: 'learning', purpose: 'unknown', confidence: 0.62 },
  'reuters.com': { name: 'Reuters', category: 'learning', purpose: 'unknown', confidence: 0.6 },
  'economist.com': { name: 'The Economist', category: 'learning', purpose: 'unknown', confidence: 0.62 },
  'wsj.com': { name: 'Wall Street Journal', category: 'learning', purpose: 'unknown', confidence: 0.62 },
  'theverge.com': { name: 'The Verge', category: 'learning', purpose: 'personal', confidence: 0.6 },
  'techcrunch.com': { name: 'TechCrunch', category: 'learning', purpose: 'unknown', confidence: 0.6 },
  'wired.com': { name: 'Wired', category: 'learning', purpose: 'personal', confidence: 0.6 },
  'skysports.com': { name: 'Sky Sports', category: 'entertainment', purpose: 'personal', confidence: 0.72 },
  'espn.com': { name: 'ESPN', category: 'entertainment', purpose: 'personal', confidence: 0.72 },

  // Shopping, Travel, Finance & Everyday Life
  'amazon.com': { name: 'Amazon', category: 'other', purpose: 'personal', confidence: 0.68 },
  'ebay.com': { name: 'eBay', category: 'other', purpose: 'personal', confidence: 0.68 },
  'etsy.com': { name: 'Etsy', category: 'other', purpose: 'personal', confidence: 0.68 },
  'asos.com': { name: 'ASOS', category: 'other', purpose: 'personal', confidence: 0.7 },
  'ikea.com': { name: 'IKEA', category: 'other', purpose: 'personal', confidence: 0.7 },
  'apple.com': { name: 'Apple', category: 'other', purpose: 'unknown', confidence: 0.55 },
  'paypal.com': { name: 'PayPal', category: 'other', purpose: 'personal', confidence: 0.65 },
  'wise.com': { name: 'Wise', category: 'other', purpose: 'unknown', confidence: 0.62 },
  'monzo.com': { name: 'Monzo', category: 'other', purpose: 'personal', confidence: 0.68 },
  'revolut.com': { name: 'Revolut', category: 'other', purpose: 'personal', confidence: 0.68 },
  'tradingview.com': { name: 'TradingView', category: 'other', purpose: 'unknown', confidence: 0.62 },
  'coinbase.com': { name: 'Coinbase', category: 'other', purpose: 'personal', confidence: 0.66 },
  'finance.yahoo.com': { name: 'Yahoo Finance', category: 'other', purpose: 'unknown', confidence: 0.6 },
  'airbnb.com': { name: 'Airbnb', category: 'other', purpose: 'personal', confidence: 0.7 },
  'booking.com': { name: 'Booking.com', category: 'other', purpose: 'personal', confidence: 0.7 },
  'skyscanner.net': { name: 'Skyscanner', category: 'other', purpose: 'personal', confidence: 0.7 },
  'thetrainline.com': { name: 'Trainline', category: 'other', purpose: 'personal', confidence: 0.68 },
  'uber.com': { name: 'Uber', category: 'other', purpose: 'personal', confidence: 0.68 },
  'ubereats.com': { name: 'Uber Eats', category: 'other', purpose: 'personal', confidence: 0.72 },
  'deliveroo.com': { name: 'Deliveroo', category: 'other', purpose: 'personal', confidence: 0.72 },
  'rightmove.co.uk': { name: 'Rightmove', category: 'other', purpose: 'personal', confidence: 0.7 },
  'zoopla.co.uk': { name: 'Zoopla', category: 'other', purpose: 'personal', confidence: 0.7 },
  'strava.com': { name: 'Strava', category: 'other', purpose: 'personal', confidence: 0.72 },
  'chess.com': { name: 'Chess.com', category: 'entertainment', purpose: 'personal', confidence: 0.76 },
  'lichess.org': { name: 'Lichess', category: 'entertainment', purpose: 'personal', confidence: 0.76 },
  'imdb.com': { name: 'IMDb', category: 'entertainment', purpose: 'personal', confidence: 0.7 },
  'letterboxd.com': { name: 'Letterboxd', category: 'entertainment', purpose: 'personal', confidence: 0.72 },
  'store.steampowered.com': { name: 'Steam', category: 'entertainment', purpose: 'personal', confidence: 0.75 },
  'steamcommunity.com': { name: 'Steam', category: 'entertainment', purpose: 'personal', confidence: 0.75 },
  'gov.uk': { name: 'GOV.UK', category: 'other', purpose: 'personal', confidence: 0.68 },
};

/**
 * Canonical domain consolidation so mobile/regional/alias hostnames of the SAME
 * product merge into one clean entry (e.g. m.youtube.com + youtube.com -> youtube.com).
 */
const DOMAIN_ALIASES: Record<string, string> = {
  'm.youtube.com': 'youtube.com',
  'youtu.be': 'youtube.com',
  'twitter.com': 'x.com',
  'mobile.twitter.com': 'x.com',
  'mobile.x.com': 'x.com',
  'old.reddit.com': 'reddit.com',
  'sh.reddit.com': 'reddit.com',
  'np.reddit.com': 'reddit.com',
  'new.reddit.com': 'reddit.com',
  'chat.openai.com': 'chatgpt.com',
  'open.spotify.com': 'spotify.com',
  'web.whatsapp.com': 'whatsapp.com',
  'web.telegram.org': 'telegram.org',
  'app.slack.com': 'slack.com',
  'app.notion.so': 'notion.so',
  'notion.site': 'notion.so',
  'm.facebook.com': 'facebook.com',
  'web.facebook.com': 'facebook.com',
  'm.instagram.com': 'instagram.com',
  'bbc.com': 'bbc.co.uk',
  'amazon.co.uk': 'amazon.com',
  'amazon.de': 'amazon.com',
  'amazon.fr': 'amazon.com',
  'amazon.ca': 'amazon.com',
  'amazon.es': 'amazon.com',
  'amazon.it': 'amazon.com',
  'amazon.in': 'amazon.com',
  'amazon.co.jp': 'amazon.com',
  'amazon.com.au': 'amazon.com',
  'ebay.co.uk': 'ebay.com',
  'ebay.de': 'ebay.com',
  'airbnb.co.uk': 'airbnb.com',
  'deliveroo.co.uk': 'deliveroo.com',
  'skyscanner.com': 'skyscanner.net',
  'trainline.com': 'thetrainline.com',
  'google.co.uk': 'google.com',
  'google.ca': 'google.com',
  'google.com.au': 'google.com',
  'google.de': 'google.com',
  'google.fr': 'google.com',
  'google.es': 'google.com',
  'google.it': 'google.com',
  'google.co.jp': 'google.com',
  'google.co.in': 'google.com',
  'outlook.live.com': 'outlook.com',
  'outlook.office.com': 'outlook.com',
  'outlook.office365.com': 'outlook.com',
  'store.steampowered.com': 'steamcommunity.com',
};

const SUFFIX_CANONICAL_RULES: { suffix: string; canonical: string; spec: DomainSpec }[] = [
  { suffix: '.wikipedia.org', canonical: 'wikipedia.org', spec: { name: 'Wikipedia', category: 'learning', purpose: 'learning', confidence: 0.72 } },
  { suffix: '.slack.com', canonical: 'slack.com', spec: { name: 'Slack', category: 'communication', purpose: 'work', confidence: 0.72 } },
  { suffix: '.atlassian.net', canonical: 'atlassian.net', spec: { name: 'Jira & Confluence', category: 'creation', purpose: 'work', confidence: 0.74 } },
  { suffix: '.aws.amazon.com', canonical: 'aws.amazon.com', spec: { name: 'AWS', category: 'creation', purpose: 'work', confidence: 0.75 } },
  { suffix: '.sharepoint.com', canonical: 'sharepoint.com', spec: { name: 'SharePoint', category: 'creation', purpose: 'work', confidence: 0.7 } },
  { suffix: '.substack.com', canonical: 'substack.com', spec: { name: 'Substack', category: 'learning', purpose: 'unknown', confidence: 0.6 } },
  { suffix: '.notion.site', canonical: 'notion.so', spec: { name: 'Notion', category: 'creation', purpose: 'unknown', confidence: 0.62 } },
  { suffix: '.gov.uk', canonical: 'gov.uk', spec: { name: 'GOV.UK', category: 'other', purpose: 'personal', confidence: 0.68 } },
];

export function canonicalizeDigitalDomain(domain: string): string {
  const normalized = normalizeDigitalDomain(domain);
  if (!normalized) return '';
  if (DOMAIN_ALIASES[normalized]) return DOMAIN_ALIASES[normalized];
  const suffixMatch = SUFFIX_CANONICAL_RULES.find((entry) => normalized.endsWith(entry.suffix));
  if (suffixMatch) return suffixMatch.canonical;
  // Strip common mobile/web/app prefixes if the parent domain is a known exact service
  const stripped = normalized.replace(/^(?:m|mobile|app|web|beta|my)\./, '');
  if (stripped !== normalized && KNOWN_EXACT_DOMAINS[stripped]) {
    return DOMAIN_ALIASES[stripped] ?? stripped;
  }
  return normalized;
}

export function classifyDigitalApplication(application: string, deviceId: string, rules: DigitalActivityRule[]): DigitalClassification {
  const applicationId = normalizeDigitalApplication(application);
  const rule = rules.find((item) => item.deviceId === deviceId && item.applicationId === applicationId);
  if (!applicationId || ignoredApplications.has(applicationId) || rule?.excluded) {
    return {
      applicationId,
      applicationName: rule?.alias?.trim() || displayApplicationName(applicationId, application),
      category: rule?.category ?? 'other',
      purpose: rule?.purpose ?? 'unknown',
      confidence: rule ? 1 : 0,
      provenance: rule ? 'user_rule' : 'unclassified',
      excluded: true,
    };
  }

  const matched = applicationId === 'chatgpt'
    ? { category: 'ai_assistance' as const, purpose: 'unknown' as const, confidence: 0.4 }
    : categoryDefaults.find((candidate) => candidate.applications.some((name) => applicationId.includes(name)));
  const base = matched ?? { category: 'other' as const, purpose: 'unknown' as const, confidence: 0.3 };
  const hasRule = Boolean(rule);
  return {
    applicationId,
    applicationName: rule?.alias?.trim() || displayApplicationName(applicationId, application),
    category: rule?.category ?? base.category,
    purpose: rule?.purpose ?? base.purpose,
    confidence: hasRule ? 1 : base.confidence,
    provenance: hasRule ? 'user_rule' : base.purpose === 'unknown' ? 'unclassified' : 'system_default',
    excluded: false,
  };
}

export function classifyDigitalDomain(domain: string, deviceId: string, rules: DigitalActivityRule[]): DigitalClassification {
  const normalizedDomain = normalizeDigitalDomain(domain);
  const canonicalDomain = canonicalizeDigitalDomain(normalizedDomain);
  const applicationId = canonicalDomain ? `web:${canonicalDomain}` : '';
  const rawApplicationId = normalizedDomain ? `web:${normalizedDomain}` : '';
  const rule = rules.find((item) =>
    item.deviceId === deviceId && (item.applicationId === applicationId || item.applicationId === rawApplicationId),
  );
  if (!normalizedDomain || (isBrowserNoiseDomain(normalizedDomain) && !rule) || rule?.excluded) {
    return {
      applicationId,
      applicationName: rule?.alias?.trim() || normalizedDomain || 'Website',
      category: rule?.category ?? 'browser',
      purpose: rule?.purpose ?? 'unknown',
      confidence: rule ? 1 : 0,
      provenance: rule ? 'user_rule' : 'unclassified',
      excluded: true,
    };
  }
  const system = classifyDomainDefault(canonicalDomain, normalizedDomain);
  return {
    applicationId,
    applicationName: rule?.alias?.trim() || system.name,
    category: rule?.category ?? system.category,
    purpose: rule?.purpose ?? system.purpose,
    confidence: rule ? 1 : system.confidence,
    provenance: rule ? 'user_rule' : system.purpose === 'unknown' ? 'unclassified' : 'system_default',
    excluded: false,
  };
}

export function normalizeDigitalApplication(application: string) {
  return application.toLowerCase().replace(/\.exe$/, '').replace(/[^a-z0-9-]/g, '');
}

export function normalizeDigitalDomain(domain: string) {
  const value = domain.trim().toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,62})\.)+[a-z]{2,63}$/.test(value) ? value : '';
}

function classifyDomainDefault(canonicalDomain: string, normalizedDomain: string): DomainSpec {
  if (KNOWN_EXACT_DOMAINS[normalizedDomain]) return KNOWN_EXACT_DOMAINS[normalizedDomain];
  if (KNOWN_EXACT_DOMAINS[canonicalDomain]) return KNOWN_EXACT_DOMAINS[canonicalDomain];
  const suffixMatch = SUFFIX_CANONICAL_RULES.find((entry) => normalizedDomain.endsWith(entry.suffix));
  if (suffixMatch) return suffixMatch.spec;
  // Unfamiliar URLs stay honest and display cleanly as their bare domain (never fabricated)
  return {
    name: canonicalDomain || normalizedDomain || 'Website',
    category: 'browser',
    purpose: 'unknown',
    confidence: 0.4,
  };
}

export function displayApplicationName(applicationId: string, fallback: string) {
  const names: Record<string, string> = {
    chrome: 'Google Chrome',
    msedge: 'Microsoft Edge',
    brave: 'Brave',
    firefox: 'Firefox',
    opera: 'Opera',
    safari: 'Safari',
    arc: 'Arc',
    code: 'VS Code',
    cursor: 'Cursor',
    antigravity: 'Antigravity',
    windsurf: 'Windsurf',
    devenv: 'Visual Studio',
    rider64: 'JetBrains Rider',
    webstorm64: 'WebStorm',
    pycharm64: 'PyCharm',
    idea64: 'IntelliJ IDEA',
    winword: 'Microsoft Word',
    excel: 'Microsoft Excel',
    powerpnt: 'Microsoft PowerPoint',
    onenote: 'OneNote',
    outlook: 'Outlook',
    olk: 'Outlook',
    teams: 'Microsoft Teams',
    'ms-teams': 'Microsoft Teams',
    slack: 'Slack',
    discord: 'Discord',
    whatsapp: 'WhatsApp',
    telegram: 'Telegram',
    zoom: 'Zoom',
    spotify: 'Spotify',
    notion: 'Notion',
    obsidian: 'Obsidian',
    figma: 'Figma',
    linear: 'Linear',
    steam: 'Steam',
    steamwebhelper: 'Steam',
    vlc: 'VLC',
    windowsterminal: 'Terminal',
    wt: 'Terminal',
    powershell: 'PowerShell',
    pwsh: 'PowerShell',
    cmd: 'Command Prompt',
    explorer: 'File Explorer',
    notepad: 'Notepad',
    photoshop: 'Photoshop',
    illustrator: 'Illustrator',
    premiere: 'Premiere Pro',
    blender: 'Blender',
    snippingtool: 'Snipping Tool',
    chatgpt: 'ChatGPT',
    claude: 'Claude',
    instagram: 'Instagram',
    youtube: 'YouTube',
    tiktok: 'TikTok',
    reddit: 'Reddit',
    x: 'X',
    netflix: 'Netflix',
    strava: 'Strava',
    duolingo: 'Duolingo',
    kindle: 'Kindle',
    anki: 'Anki',
  };
  if (names[applicationId]) return names[applicationId];
  const cleaned = fallback.replace(/\.exe$/i, '').trim();
  if (!cleaned) return applicationId;
  // Cleanly capitalize all-lowercase single-word process names (e.g. "postman" -> "Postman")
  if (/^[a-z][a-z0-9-]*$/.test(cleaned)) {
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  return cleaned;
}
