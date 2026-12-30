import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { requireApiAuth } from '../auth.js';
import { checkRateLimit } from '../rateLimit.js';
import { config } from '../config.js';
import { processQuery } from '../core/engine.js';
import { log } from '../core/logger.js';
import { addLog, getSetting } from '../db.js';
import { isLanguage, type Language } from '../language.js';
export const queryRoutes = Router();

export const handleQuery = async (req: Request, res: Response): Promise<void> => {
  const body = req.body as {
    sessionId?: string;
    userId?: string;
    text?: string;
    channel?: string;
    language?: unknown;
  };
  const channel = body.channel === 'monitor' || body.channel === 'alexa' ? body.channel : 'api';
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) {
    res.status(400).json({ error: 'text erforderlich' });
    return;
  }
  if (text.length > config.queryMaxChars) {
    res.status(413).json({ error: `text zu lang (max. ${config.queryMaxChars} Zeichen)` });
    return;
  }
  // Optionale Antwortsprache: nur exakt de/en, vor Engine/LLM/Tool-Aufrufen
  // ablehnen. Fehlt das Feld, bleibt das bisherige Verhalten unveraendert.
  let language: Language | undefined;
  if (body.language !== undefined) {
    if (!isLanguage(body.language)) {
      res.status(400).json({ error: 'language muss de oder en sein', code: 'invalid_language' });
      return;
    }
    language = body.language;
  }
  // Header X-Alexa-Skill-Id ist NICHT vertrauenswuerdig (frei setzbar, wer das
  // API_TOKEN hat) - reine Log-Info, keine Sicherheitsgrenze. Die autoritative
  // applicationId-Pruefung macht die Lambda (sb.skill_id). Hier nur Warnung.
  const skillId = String(req.headers['x-alexa-skill-id'] ?? '').slice(0, 120);
  if (skillId && config.alexaSkillId && skillId !== config.alexaSkillId) {
    log.warn('[query] Skill-ID-Mismatch', { header: skillId, expected: config.alexaSkillId });
  }
  const result = await processQuery({
    sessionId: body.sessionId ?? 'api-test',
    userId: body.userId,
    text,
    channel,
    language,
  });
  res.json(result);
};

// Vor der Auth: fehlgeschlagene Token-Versuche duerfen das Limit nicht
// umgehen. Schluessel ist die Client-IP, nicht die frei waehlbare userId.
function queryRateLimit(req: Request, res: Response, next: NextFunction): void {
  const key = `query:ip:${req.ip ?? 'unbekannt'}`;
  if (!checkRateLimit(key, Date.now(), 60_000, config.queryRateMax)) {
    res.status(429).json({ error: 'zu viele Anfragen, spaeter erneut' });
    return;
  }
  next();
}

queryRoutes.post('/api/query', queryRateLimit, requireApiAuth, handleQuery);

export const handleLambdaTrace = (req: Request, res: Response) => {
  const body = req.body as { sessionId?: string; event?: string; elapsedMs?: number; note?: string };
  if (getSetting('debug_logging') === '1') {
    // Felder whitelisten und begrenzen: kein kompletter Request-Body (PII).
    const event = String(body.event ?? '?').slice(0, 40);
    const note = String(body.note ?? '').slice(0, 200);
    addLog({
      sessionId: String(body.sessionId ?? 'lambda').slice(0, 120),
      query: `event=${event}${note ? ` note=${note}` : ''}`,
      route: `lambda-trace:${event}`,
      response: '',
      durationMs: Number.isFinite(Number(body.elapsedMs)) ? Number(body.elapsedMs) : 0,
      trace: [],
    });
  }
  res.status(204).end();
};
// Unter /api (nicht /admin): der Adapter-/Lambda-Endpunkt braucht keinen Admin-Login.
// Der Admin-Alias (/admin/api/lambda-trace) wird in app.ts unter dem Admin-Prefix registriert.
queryRoutes.post('/api/lambda-trace', requireApiAuth, handleLambdaTrace);
