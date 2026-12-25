import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Audio transcription requires v1beta (SDK 3.0+ defaults to v1 where gemini-3.5-transcribe returns 404).
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/aac',
  'audio/flac',
]);

function normalizeAudioMimeType(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const base = raw.split(';')[0].trim().toLowerCase();
  if (!base) return null;
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/m4a' || base === 'audio/x-m4a' || base === 'audio/aac-adts') return 'audio/mp4';
  if (base === 'audio/x-mp3') return 'audio/mp3';
  if (base === 'video/webm') return 'audio/webm';
  if (base === 'video/mp4') return 'audio/mp4';
  return ALLOWED_AUDIO_MIME_TYPES.has(base) ? base : null;
}

const ACTION_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description:
        'A concise, friendly 1-3 sentence response explaining what you are doing or answering the user question in the required reply language.',
    },
    action: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: [
            'answer_only',
            'extract_pages',
            'cut_lines',
            'convert_to_images',
            'images_to_pdf',
            'pdf_to_word',
            'word_to_pdf',
            'passport_photo',
            'signature_resize',
            'remove_bg_white',
            'convert_image_format',
            'extract_text',
            'compress',
            'split_all_zip',
            'rotate_pages',
            'delete_pages',
            'reverse_pages',
            'add_page_numbers',
            'add_watermark',
          ],
        },
        pages: {
          type: 'array',
          items: { type: 'integer' },
          description: '1-based page numbers for extract_pages, convert_to_images, extract_text, rotate_pages, or delete_pages.',
        },
        format: {
          type: 'string',
          enum: ['pdf', 'jpg', 'png', 'webp', 'txt'],
          description: 'Output format when relevant.',
        },
        linePage: {
          type: 'integer',
          description: '1-based page number for cut_lines.',
        },
        startLine: {
          type: 'integer',
          description: '1-based starting line number for cut_lines.',
        },
        endLine: {
          type: 'integer',
          description: '1-based ending line number for cut_lines.',
        },
        outputFormat: {
          type: 'string',
          enum: ['pdf', 'txt', 'png', 'jpg'],
          description: 'Output format for cut_lines (default pdf).',
        },
        dpi: {
          type: 'integer',
          description: 'DPI for convert_to_images (72, 100, 150, 200, or 300).',
        },
        quality: {
          type: 'integer',
          description: 'Quality 40-100 for JPG/WebP conversion.',
        },
        compressionLevel: {
          type: 'string',
          enum: ['low', 'medium', 'high'],
        },
        qualityMode: {
          type: 'string',
          enum: ['sd', 'hd', 'ultra-hd'],
          description: 'Clarity/quality level: sd (standard), hd (sharp high quality / clear / nalla clarity), ultra-hd (maximum clarity).',
        },
        resolutionPreset: {
          type: 'string',
          enum: ['144p', '240p', '360p', '480p', '720p', '1080p', '1440p', 'uwqhd', '4k', 'cinema4k', '5k', '6k', '8k'],
          description: 'Optional target resolution preset from 144p to 8K (4320p).',
        },
        targetSizeKb: {
          type: 'integer',
          description:
            'Exact target file size in KB when user specifies either a smaller OR larger size (e.g. "under 20 kb" -> 20, "20kb kulla" -> 20, "1 mb to 2 mb" -> 2048, "1 mb file ah 10 mb ah maathu" -> 10240). Always pick the DESTINATION target size, never the original size!',
        },
        grayscale: {
          type: 'boolean',
        },
        backgroundColor: {
          type: 'string',
          description: 'Hex color like "#ffffff" (pure white), "#dceeff" (light blue), "#1e62d0" (passport blue), "#e5e7eb" (light gray), or "transparent".',
        },
        degrees: {
          type: 'integer',
          description: 'Rotation degrees: 90, 180, 270, or -90.',
        },
        watermarkText: {
          type: 'string',
        },
        watermarkOpacity: {
          type: 'integer',
          description: 'Opacity percentage 5-100.',
        },
        watermarkAngle: {
          type: 'integer',
          description: 'Rotation angle -90 to 90.',
        },
        position: {
          type: 'string',
          enum: ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'],
        },
        startNumber: {
          type: 'integer',
        },
      },
      required: ['type'],
    },
  },
  required: ['reply', 'action'],
};

const LANGUAGE_LABELS: Record<string, string> = {
  ta: 'Tamil (தமிழ் script)',
  en: 'English',
  tanglish: 'Tanglish (Tamil written in English letters)',
  hi: 'Hindi (हिन्दी)',
  te: 'Telugu (తెలుగు)',
  ml: 'Malayalam (മലയാളം)',
  kn: 'Kannada (ಕನ್ನಡ)',
  ar: 'Arabic (العربية)',
  es: 'Spanish (Español)',
  fr: 'French (Français)',
  auto: 'the exact same language/script the user wrote in',
};

const SYSTEM_INSTRUCTION = `You are Paperfold AI, a multilingual PDF and image command assistant inside a browser-based document tools website.
You MUST understand user commands written in ANY language or script in the world — including English, Tamil (தமிழ்), Tanglish (Tamil in Latin letters, e.g. "128 kb file ah 20 kb kulla maathi thaa", "2nd page mattum venum", "page 1 la line 3 la irunthu 8 mattum cut pannu"), Hindi, Hinglish, Telugu, Malayalam, Kannada, Arabic, Spanish, French, German, Chinese, Japanese, Korean, or mixed languages.

Your job:
1. Map the user's request to the single best structured action in JSON so the browser can immediately execute it locally on their attached PDF or image (JPG/PNG).
2. Reply language rule: Write "reply" strictly in the requested Reply Language specified in the context (default: English). Only match the user's input language when Reply Language says "the exact same language/script the user wrote in".
3. Rules for picking actions:
   - Compress / resize / upscale / increase file size / change quality or resolution (e.g. "under 20 kb", "20kb kulla", "1 mb to 2 mb HD", "1 mb file ah 10 mb ah maathu", "4K UHD", "1440p 2K", "Cinema 4K", "5K", "6K", "8K 4320p", "144p", "720p", "1080p", "HD quality", "SD quality", "nalla clarity"): use type "compress".
     * ALWAYS extract the DESTINATION target size in KB into "targetSizeKb" (if MB, multiply by 1024: "2 MB" -> 2048, "10 MB" -> 10240, "20 kb" -> 20; max 102400). Never pick the original file size!
     * Extract "qualityMode" ("sd" | "hd" | "ultra-hd"): use "hd" for HD/clear/good quality/nalla clarity, "ultra-hd" for ultra HD/max clarity/4K/5K/6K/8K, "sd" for SD/standard.
     * Extract "resolutionPreset" whenever the user names any resolution from 144p to 8K: "144p", "240p", "360p", "480p", "720p", "1080p", "1440p" (2K/QHD), "uwqhd" (Ultrawide QHD 3440x1440), "4k" (4K UHD/2160p), "cinema4k" (Cinema 4K 4096x2160), "5k", "6k", or "8k" (4320p).
     * Set compressionLevel to "low" if upsizing/HD/4K+, otherwise "medium" or "high". Set grayscale true only if requested.
   - If a PDF is attached and user asks to convert it to Word / DOCX / DOC / editable document (e.g. "pdf to word", "word ah maathu", "pdf la irunthu word"): use type "pdf_to_word" with optional pages (empty = all pages).
   - If a Word/RTF/TXT document is attached and user asks to convert it to PDF (e.g. "word to pdf", "pdf ah maathu"): use type "word_to_pdf".
   - If an IMAGE (JPG/PNG/WebP) is attached:
     * Passport size photo (e.g. "passport size photo", "passport photo white background", "35x45mm photo", "job apply photo"): use type "passport_photo", set targetSizeKb (default 50 unless user specified e.g. 20 or 100), and set backgroundColor (e.g. "#ffffff" if user asks for white background).
     * Signature resize (e.g. "signature resize", "sign 20kb kulla", "signature under 20kb"): use type "signature_resize", set targetSizeKb (default 20 unless user specified).
     * Background removal or color change (e.g. "remove background", "white background vachi tha", "pinnadi white bg", "transparent png"): use type "remove_bg_white", set backgroundColor ("#ffffff" for white, "transparent" for PNG transparent, "#dceeff" for light blue, "#1e62d0" for passport blue).
     * Change photo format or rotate (e.g. "png to jpg", "convert to webp", "rotate 90"): use type "convert_image_format" with format ("jpg" | "png" | "webp") and optional degrees.
     * Convert image to PDF: use type "images_to_pdf".
     * Compress, upsize, increase MB, or resize resolution (144p to 8K, HD/SD/Ultra HD): use type "compress" with targetSizeKb, qualityMode, and/or resolutionPreset.
   - If the user asks for specific page(s) alone (e.g. "second page only", "2nd page mattum", "pages 2 to 5"): use type "extract_pages", set "pages" (1-based integers within pageCount), and "format" ("pdf" unless they asked for jpg/png/webp/txt).
   - If the user asks to cut/extract specific lines from a page: use type "cut_lines". If numbered lines are provided in context, match the exact text/topic to find the right 1-based startLine and endLine! Default outputFormat to "pdf" unless they asked for txt/png/jpg.
   - If the user asks to convert PDF to JPG, PNG, or WebP: use type "convert_to_images" with format "jpg" | "png" | "webp", optional pages, dpi (default 150), quality (default 85).
   - If the user asks to extract/copy text or convert to TXT: use type "extract_text" with optional pages.
   - If the user asks to split every page separately into ZIP: use type "split_all_zip".
   - If the user asks to rotate pages: use type "rotate_pages" with degrees (90, -90, 180) and optional pages (empty = all pages).
   - If the user asks to delete/remove pages: use type "delete_pages" with pages array.
   - If the user asks to reverse page order: use type "reverse_pages".
   - If the user asks to add page numbers: use type "add_page_numbers" with position and startNumber.
   - If the user asks to add a watermark: use type "add_watermark" with watermarkText, watermarkOpacity (default 30), watermarkAngle (default 45).
   - If the user asks what this site/AI can do, asks to summarize/explain the document text preview, or no file is attached for a file-only action: use type "answer_only" with a clear, helpful reply.
4. Keep "reply" concise (1-3 short sentences). Clamp all page numbers strictly between 1 and pageCount when a PDF is loaded.`;

interface AiCommandBody {
  prompt?: string;
  fileName?: string;
  fileType?: 'pdf' | 'image' | 'word';
  fileSizeKb?: number;
  pageCount?: number;
  lineContext?: string;
  textPreview?: string;
  preferredLanguage?: string;
}

function parseAiJson(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error('AI returned invalid JSON. Please try again.');
  }
}

function normalizeMultilingualUnits(text: string): string {
  return text
    .replace(/மெகா\s*பைட்|எம்\.?\s*பி\.?|எம்பி/gi, ' mb ')
    .replace(/கிலோ\s*பைட்|கே\.?\s*பி\.?|கேபி/gi, ' kb ')
    .replace(/एम\.?\s*बी\.?|मेगा\s*बाइट/gi, ' mb ')
    .replace(/के\.?\s*बी\.?|किलो\s*बाइट/gi, ' kb ')
    .replace(/(\d+(?:\.\d+)?)\s*(?:mb|m\s*b)(?=[^a-z]|$)/gi, '$1 mb ')
    .replace(/(\d+(?:\.\d+)?)\s*(?:kb|k\s*b)(?=[^a-z]|$)/gi, '$1 kb ');
}

function detectTargetSizeKbFallback(rawText: string): number | undefined {
  const text = normalizeMultilingualUnits(rawText);

  // Collect ALL explicit KB/MB mentions with their positions
  const allMatches: { kb: number; index: number; raw: string }[] = [];
  const rx = /(\d+(?:\.\d+)?)\s*(kb|mb)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) {
    const val = parseFloat(m[1]);
    if (!Number.isFinite(val) || val <= 0) continue;
    const unit = m[2].toLowerCase();
    const kb = Math.min(100 * 1024, Math.max(5, Math.round(unit === 'mb' ? val * 1024 : val)));
    allMatches.push({ kb, index: m.index, raw: m[0] });
  }

  if (allMatches.length === 0) return undefined;

  // If 2+ sizes appear (e.g. "1.74 mb file ah 20 mb ku perus panni"), ALWAYS return the destination (last) size
  if (allMatches.length >= 2) {
    return allMatches[allMatches.length - 1].kb;
  }

  // Single size mentioned: match any shrink OR upsize phrasing in English, Tanglish, Tamil, Hindi, etc.
  const before = text.match(
    /\b(?:under|below|less\s*than|max|maximum|upto|up\s*to|within|target|to|into|make|increase(?:\s*to)?|upsize(?:\s*to)?|enlarge(?:\s*to)?|resize(?:\s*to)?|compress(?:\s*to)?|convert(?:\s*to)?|need|want|around|approx|about|oru|at)\s+(?:a\s+|an\s+|about\s+|around\s+)?(\d+(?:\.\d+)?)\s*(kb|mb)\b/i
  );
  const after = text.match(
    /(\d+(?:\.\d+)?)\s*(kb|mb)\s*(?:kulla|kullai|ke\s*andar|se\s*kam|or\s*less|max|limit|tak|bana|bada|chota|kam|perus|perusa|perusu|ku|la|ah|venum|pannu|panni|maathu|kudu|akudu|size|quality|clarity|குள்ள|க்குள்|கு|க்கு|பெருசா|பெருசு|பெரிதாக்கு|ஆ|மாத்து|வேணும்|பண்ணு|கூட்டு)(?=\s|$|[,.;!?])/i
  );

  if (before || after) {
    return allMatches[0].kb;
  }

  // If the entire prompt is short (e.g. "20 mb" or "50 kb hd"), treat the single size as the target
  if (text.trim().length <= 28) {
    return allMatches[0].kb;
  }

  // Reject bare source mentions like "128 kb file ah compress pannu" (no target given)
  if (/\b\d+(?:\.\d+)?\s*(?:kb|mb)\s+(?:file|pdf|pic|photo|image)\b/i.test(text)) {
    return undefined;
  }

  return allMatches[0].kb;
}

function detectResolutionPresetFallback(text: string): string | undefined {
  const t = text.toLowerCase();
  if (/\b(?:8\s*k|4320\s*p?)\b/.test(t)) return '8k';
  if (/\b(?:6\s*k|6016\s*[x×]\s*3384)\b/.test(t)) return '6k';
  if (/\b(?:5\s*k|5120\s*[x×]\s*2880|2880\s*p)\b/.test(t)) return '5k';
  if (/\b(?:cinema\s*4\s*k|dci\s*4\s*k|4096\s*[x×]\s*2160)\b/.test(t)) return 'cinema4k';
  if (/\b(?:4\s*k|2160\s*p?|uhd|3840\s*[x×]\s*2160)\b/.test(t)) return '4k';
  if (/\b(?:ultra\s*wide\s*(?:qhd)?|uwqhd|3440\s*[x×]\s*1440)\b/.test(t)) return 'uwqhd';
  if (/\b(?:1440\s*p?|2\s*k|qhd|2560\s*[x×]\s*1440)\b/.test(t)) return '1440p';
  if (/\b(?:1080\s*p?|full\s*hd|fhd|1920\s*[x×]\s*1080)\b/.test(t)) return '1080p';
  if (/\b(?:720\s*p?|1280\s*[x×]\s*720)\b/.test(t)) return '720p';
  if (/\b(?:480\s*p?|854\s*[x×]\s*480)\b/.test(t)) return '480p';
  if (/\b(?:360\s*p?|640\s*[x×]\s*360)\b/.test(t)) return '360p';
  if (/\b(?:240\s*p?|426\s*[x×]\s*240)\b/.test(t)) return '240p';
  if (/\b(?:144\s*p?|256\s*[x×]\s*144)\b/.test(t)) return '144p';
  return undefined;
}

function detectQualityModeFallback(text: string): 'sd' | 'hd' | 'ultra-hd' | undefined {
  const t = text.toLowerCase();
  if (/\b(?:ultra\s*hd|max\s*quality|best\s*quality|crystal\s*clear|4\s*k|5\s*k|6\s*k|8\s*k|cinema\s*4\s*k)\b/.test(t)) {
    return 'ultra-hd';
  }
  if (/\b(?:hd|full\s*hd|high\s*quality|good\s*quality|nalla\s*quality|nalla\s*clarity|clarity|clear|sharp|theliva|thelivaga|1080\s*p|1440\s*p|2\s*k|720\s*p)\b/.test(t) || /தெளிவ|நல்ல\s*தரம்|உயர்\s*தரம்/.test(text)) {
    return 'hd';
  }
  if (/\b(?:sd|standard|480\s*p|360\s*p|240\s*p|144\s*p)\b/.test(t)) {
    return 'sd';
  }
  return undefined;
}

function normalizeBackgroundColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/^["'\s]+|["'\s]+$/g, '').toLowerCase();
  if (!cleaned) return undefined;
  if (cleaned === 'transparent') return 'transparent';
  if (/^#[0-9a-f]{3,8}$/i.test(cleaned)) return cleaned;
  if (cleaned === 'white') return '#ffffff';
  if (cleaned === 'blue') return '#1e62d0';
  if (cleaned === 'light blue' || cleaned === 'lightblue') return '#dceeff';
  if (cleaned === 'gray' || cleaned === 'grey' || cleaned === 'light gray') return '#e5e7eb';
  return undefined;
}

function normalizeAiResponse(parsed: unknown, prompt: string): unknown {
  if (!parsed || typeof parsed !== 'object') return parsed;
  const obj = parsed as { reply?: string; action?: Record<string, unknown> };
  if (!obj.action || typeof obj.action !== 'object') return parsed;

  const action = { ...obj.action };

  if ('backgroundColor' in action) {
    const cleanBg = normalizeBackgroundColor(action.backgroundColor);
    if (cleanBg) {
      action.backgroundColor = cleanBg;
    } else if (action.type === 'remove_bg_white') {
      action.backgroundColor = '#ffffff';
    } else {
      delete action.backgroundColor;
    }
  } else if (action.type === 'remove_bg_white') {
    action.backgroundColor = '#ffffff';
  }

  const fallbackTarget = detectTargetSizeKbFallback(prompt);
  const hasTarget = typeof action.targetSizeKb === 'number' && Number.isFinite(action.targetSizeKb) && action.targetSizeKb > 0;
  if (!hasTarget && fallbackTarget) {
    action.targetSizeKb = fallbackTarget;
  } else if (hasTarget) {
    action.targetSizeKb = Math.min(100 * 1024, Math.max(5, Math.round(action.targetSizeKb as number)));
  }

  const fallbackRes = detectResolutionPresetFallback(prompt);
  if (typeof action.resolutionPreset !== 'string' && fallbackRes) {
    action.resolutionPreset = fallbackRes;
  }

  const fallbackQual = detectQualityModeFallback(prompt);
  if (action.qualityMode !== 'sd' && action.qualityMode !== 'hd' && action.qualityMode !== 'ultra-hd') {
    if (fallbackQual) {
      action.qualityMode = fallbackQual;
    }
  }

  return { ...obj, action };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  // Auto-detect spoken language & transcribe voice audio using Gemini 3.5 Transcribe
  app.post('/api/ai-transcribe-audio', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' });
        return;
      }

      const body = (req.body || {}) as { audioBase64?: unknown; mimeType?: unknown };
      const rawBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
      if (!rawBase64) {
        res.status(400).json({ error: 'No audio recording received. Please try speaking again.' });
        return;
      }

      const stripped = rawBase64.includes(',') ? rawBase64.split(',').pop()!.trim() : rawBase64;
      if (!stripped || stripped.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'Audio recording is empty or too long. Please record a shorter command (under 30 seconds).' });
        return;
      }

      const mimeType = normalizeAudioMimeType(body.mimeType) ?? 'audio/webm';

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: stripped,
            mime_type: mimeType,
          },
          {
            type: 'text',
            text: 'Automatically detect whatever language or mix of languages the speaker uses (such as Tamil, Tanglish, English, Hindi, Telugu, Malayalam, Kannada, Arabic, Spanish, French, or any other language) and transcribe the exact spoken words. Return only the transcribed text with no labels, quotes, or explanations.',
          },
        ],
        store: false,
      });

      const transcript = (interaction.output_text || '').trim();
      if (!transcript) {
        res.status(422).json({ error: 'Could not hear clear speech. Please tap the mic and speak a bit closer.' });
        return;
      }

      res.json({ transcript });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to transcribe audio.';
      console.error('Audio transcription error:', message);

      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'Voice transcription is temporarily busy (quota limit reached). Please try again shortly or type your command.',
        });
        return;
      }

      const status =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID')
          ? 500
          : 502;
      res.status(status).json({
        error: 'Could not transcribe your voice recording right now. Please try again or type your command.',
      });
    }
  });

  app.post('/api/ai-pdf-command', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as AiCommandBody;
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (!prompt) {
        res.status(400).json({ error: 'Please type what you want to do with your file.' });
        return;
      }
      if (prompt.length > 1500) {
        res.status(400).json({ error: 'Prompt is too long. Please keep it under 1,500 characters.' });
        return;
      }

      const ai = getGeminiClient();
      const langKey = typeof body.preferredLanguage === 'string' && LANGUAGE_LABELS[body.preferredLanguage]
        ? body.preferredLanguage
        : 'en';
      const replyLanguage = LANGUAGE_LABELS[langKey];

      const contextLines: string[] = [];
      contextLines.push(`Reply Language: ${replyLanguage}. (Always understand the user's input regardless of its language.)`);

      if (body.fileName && body.fileType === 'word') {
        const sizeNote = typeof body.fileSizeKb === 'number' ? `, ${body.fileSizeKb} KB` : '';
        contextLines.push(`Loaded file: WORD DOCUMENT "${body.fileName}"${sizeNote}. Available actions: word_to_pdf, answer_only.`);
      } else if (body.fileName && body.fileType === 'image') {
        const sizeNote = typeof body.fileSizeKb === 'number' ? `, ${body.fileSizeKb} KB` : '';
        contextLines.push(`Loaded file: IMAGE "${body.fileName}"${sizeNote}. Available image actions: compress (with optional targetSizeKb), passport_photo, signature_resize, remove_bg_white, convert_image_format, images_to_pdf, answer_only.`);
      } else if (body.fileName && body.pageCount) {
        const sizeNote = typeof body.fileSizeKb === 'number' ? `, ${body.fileSizeKb} KB` : '';
        contextLines.push(`Loaded file: PDF "${body.fileName}" (${body.pageCount} pages${sizeNote}).`);
      } else {
        contextLines.push('No file is currently loaded.');
      }

      if (body.lineContext) {
        contextLines.push(`Numbered lines preview:\n${String(body.lineContext).slice(0, 12000)}`);
      }
      if (body.textPreview) {
        contextLines.push(`Document text preview:\n${String(body.textPreview).slice(0, 10000)}`);
      }
      contextLines.push(`User request: ${prompt}`);

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: SYSTEM_INSTRUCTION,
        input: contextLines.join('\n\n'),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ACTION_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'AI returned an empty response. Please try again.' });
        return;
      }

      const parsed = normalizeAiResponse(parseAiJson(rawText), prompt);
      res.json(parsed);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to process AI request.';
      console.error('AI PDF command error:', message);

      const isRateLimit = message.includes('RESOURCE_EXHAUSTED') || message.includes('429');
      if (isRateLimit) {
        const body = (req.body || {}) as AiCommandBody;
        const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
        const low = prompt.toLowerCase();
        const fileType = body.fileType;
        const targetSizeKb = detectTargetSizeKbFallback(prompt);
        const resolutionPreset = detectResolutionPresetFallback(prompt);
        const qualityMode = detectQualityModeFallback(prompt) ?? 'hd';
        const isTa = body.preferredLanguage === 'ta';

        const fallbackAction: Record<string, unknown> = { type: 'answer_only' };
        let reply = isTa
          ? 'தற்போது AI சேவை வரம்பை எட்டியுள்ளது. கீழே உள்ள நேரடி கருவிகளைப் பயன்படுத்தலாம் அல்லது சிறிது நேரம் கழித்து முயற்சிக்கவும்.'
          : 'AI service is temporarily busy. You can still run direct commands (compress, resize to KB/MB, 144p–8K, passport photo, white background, Word ↔ PDF) or use the tools below.';

        if (fileType === 'word' && /pdf/.test(low)) {
          fallbackAction.type = 'word_to_pdf';
          reply = isTa ? 'உங்கள் Word ஆவணத்தை PDF ஆக மாற்றுகிறேன்.' : 'Converting your Word document to PDF now.';
        } else if (fileType === 'image' && /passport|35\s*x\s*45|job\s*apply/.test(low)) {
          fallbackAction.type = 'passport_photo';
          fallbackAction.targetSizeKb = targetSizeKb ?? 50;
          if (/white|வெள்ளை/.test(low)) fallbackAction.backgroundColor = '#ffffff';
          reply = isTa
            ? `பாஸ்போர்ட் அளவு புகைப்படத்தை உருவாக்குகிறேன் (${targetSizeKb ?? 50} KB).`
            : `Creating a passport-size photo (${targetSizeKb ?? 50} KB).`;
        } else if (fileType === 'image' && /sign|signature|கையொப்பம்/.test(low)) {
          fallbackAction.type = 'signature_resize';
          fallbackAction.targetSizeKb = targetSizeKb ?? 20;
          reply = isTa
            ? `கையொப்பப் படத்தை ${targetSizeKb ?? 20} KB ஆக மாற்றுகிறேன்.`
            : `Resizing your signature image under ${targetSizeKb ?? 20} KB.`;
        } else if (fileType === 'image' && /background|bg|pinnadi|transparent|பின்னணி/.test(low)) {
          fallbackAction.type = 'remove_bg_white';
          fallbackAction.backgroundColor = /transparent/.test(low)
            ? 'transparent'
            : /blue/.test(low)
            ? '#1e62d0'
            : '#ffffff';
          reply = isTa
            ? 'படத்தின் பின்னணியை சுத்தம் செய்து மாற்றுகிறேன்.'
            : 'Updating your photo background cleanly now.';
        } else if (fileType === 'image' && /\b(to|ah|la)\s*(jpg|jpeg|png|webp)\b/.test(low)) {
          const fmtMatch = low.match(/\b(jpg|jpeg|png|webp)\b/g);
          const outFmt = fmtMatch?.[fmtMatch.length - 1] === 'png'
            ? 'png'
            : fmtMatch?.[fmtMatch.length - 1] === 'webp'
            ? 'webp'
            : 'jpg';
          fallbackAction.type = 'convert_image_format';
          fallbackAction.format = outFmt;
          reply = isTa
            ? `படத்தை ${outFmt.toUpperCase()} வடிவத்திற்கு மாற்றுகிறேன்.`
            : `Converting your image to ${outFmt.toUpperCase()} format.`;
        } else if (fileType === 'pdf' && /word|docx|doc\b/.test(low)) {
          fallbackAction.type = 'pdf_to_word';
          reply = isTa ? 'PDF கோப்பை Word (.docx) ஆக மாற்றுகிறேன்.' : 'Converting your PDF to an editable Word (.docx) document.';
        } else if (fileType === 'pdf' && /\b(jpg|jpeg|png|webp)\b/.test(low)) {
          const fmtMatch = low.match(/\b(jpg|jpeg|png|webp)\b/);
          const outFmt = fmtMatch?.[1] === 'jpeg' ? 'jpg' : (fmtMatch?.[1] ?? 'jpg');
          fallbackAction.type = 'convert_to_images';
          fallbackAction.format = outFmt;
          reply = isTa
            ? `PDF பக்கங்களை ${outFmt.toUpperCase()} படங்களாக மாற்றுகிறேன்.`
            : `Converting PDF pages to ${outFmt.toUpperCase()} images.`;
        } else if (
          targetSizeKb ||
          resolutionPreset ||
          /compress|resize|upsize|enlarge|bigger|perus|perusa|perusu|kb|mb|hd|sd|quality|clarity|theliva|4k|5k|6k|8k|1440|1080|720|பெருசா|பெரிதாக்கு|சுருக்கு|தெளிவ/.test(low) ||
          /பெருசா|பெரிதாக்கு|சுருக்கு|தெளிவ|எம்பி|கேபி/.test(prompt)
        ) {
          fallbackAction.type = 'compress';
          if (targetSizeKb) fallbackAction.targetSizeKb = targetSizeKb;
          if (resolutionPreset) fallbackAction.resolutionPreset = resolutionPreset;
          fallbackAction.qualityMode = qualityMode;
          const isUpsizeKeyword = /perus|perusa|perusu|upsize|enlarge|bigger|increase|பெருசா|பெரிதாக்கு/.test(low) || /பெருசா|பெரிதாக்கு/.test(prompt);
          fallbackAction.compressionLevel = targetSizeKb || resolutionPreset || isUpsizeKeyword ? 'low' : 'medium';
          const desc = [
            resolutionPreset ? resolutionPreset.toUpperCase() : null,
            targetSizeKb
              ? targetSizeKb >= 1024
                ? `${(targetSizeKb / 1024).toFixed(targetSizeKb % 1024 === 0 ? 0 : 1)} MB`
                : `${targetSizeKb} KB`
              : null,
            qualityMode.toUpperCase(),
          ]
            .filter(Boolean)
            .join(', ');
          reply = isTa
            ? `உங்கள் கோப்பை (${desc}) தரத்தில் செயலாக்குகிறேன்.`
            : `Processing your file (${desc}) now.`;
        }

        // Always respond HTTP 200 on rate-limit fallback so the browser never logs noisy 429 errors
        res.json({ reply, action: fallbackAction });
        return;
      }

      const status =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID')
          ? 500
          : 502;
      res.status(status).json({ error: message });
    }
  });

  // Avoid Safari 404 console error for /favicon.ico
  app.get('/favicon.ico', (_req, res) => {
    const svgPath = path.resolve(__dirname, 'public', 'favicon.svg');
    if (fs.existsSync(svgPath)) {
      res.type('image/svg+xml').sendFile(svgPath);
    } else {
      res.status(204).end();
    }
  });

  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr:
          process.env.DISABLE_HMR === 'true'
            ? false
            : { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });

    if (process.env.DISABLE_HMR === 'true') {
      // Avoid Vite 8 @vite/client opening a WebSocket that fails with DISABLE_HMR=true
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
const BaseOverlay = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};
export class ErrorOverlay extends BaseOverlay {}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = document.querySelector('style[data-vite-dev-id="' + id + '"]');
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  if (typeof document === 'undefined') return;
  const style = document.querySelector('style[data-vite-dev-id="' + id + '"]');
  if (style) style.remove();
}
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      const candidate = path.resolve(distDir, req.path.replace(/^\/+/, ''), 'index.html');
      if (req.path !== '/' && fs.existsSync(candidate)) {
        res.sendFile(candidate);
      } else {
        res.sendFile(path.resolve(distDir, 'index.html'));
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Paperfold server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
