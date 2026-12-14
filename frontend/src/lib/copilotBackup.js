const COPILOT_BACKUP_PREFIX = 'pulse_copilot_backup_v1:';

function getKey(email) {
  return `${COPILOT_BACKUP_PREFIX}${String(email || 'anon').trim().toLowerCase()}`;
}

export function loadCopilotBackup(email) {
  if (!email) return { tipChecks: [], challenges: [], initialized: false };
  try {
    const raw = window.localStorage.getItem(getKey(email));
    if (!raw) return { tipChecks: [], challenges: [], initialized: false };
    const parsed = JSON.parse(raw);
    return {
      tipChecks: Array.isArray(parsed?.tipChecks) ? parsed.tipChecks : [],
      challenges: Array.isArray(parsed?.challenges) ? parsed.challenges : [],
      initialized: Boolean(parsed?.initialized),
    };
  } catch {
    return { tipChecks: [], challenges: [], initialized: false };
  }
}

export function saveCopilotBackup(email, { tipChecks = [], challenges = [] }) {
  if (!email) return;
  try {
    window.localStorage.setItem(
      getKey(email),
      JSON.stringify({
        initialized: true,
        updatedAt: new Date().toISOString(),
        tipChecks: Array.isArray(tipChecks) ? tipChecks.slice(0, 30) : [],
        challenges: Array.isArray(challenges) ? challenges.slice(0, 40) : [],
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function recordTipCheckBackup(email, tipCheck) {
  if (!email || !tipCheck?.id) return;
  const cur = loadCopilotBackup(email);
  const next = [tipCheck, ...cur.tipChecks.filter((t) => t.id !== tipCheck.id)].slice(0, 30);
  saveCopilotBackup(email, { tipChecks: next, challenges: cur.challenges });
}

export function recordChallengeBackup(email, challenge) {
  if (!email || !challenge?.id) return;
  const cur = loadCopilotBackup(email);
  const next = [challenge, ...cur.challenges.filter((c) => c.id !== challenge.id)].slice(0, 40);
  saveCopilotBackup(email, { tipChecks: cur.tipChecks, challenges: next });
}

export function computeCopilotSyncIfNeeded(email, serverDiag) {
  if (!email || !serverDiag) return null;
  const cur = loadCopilotBackup(email);
  const serverTips = Array.isArray(serverDiag.recentTipChecks) ? serverDiag.recentTipChecks : [];
  const serverChallenges = Array.isArray(serverDiag.recentChallenges) ? serverDiag.recentChallenges : [];

  if (!cur.initialized) {
    saveCopilotBackup(email, { tipChecks: serverTips, challenges: serverChallenges });
    return null;
  }

  const srvTipIds = new Set(serverTips.map((t) => t.id));
  const srvChalMap = new Map(serverChallenges.map((c) => [c.id, c]));

  const missingTips = cur.tipChecks.filter((t) => t?.id && !srvTipIds.has(t.id));
  const missingOrNewerChallenges = cur.challenges.filter((c) => {
    if (!c?.id) return false;
    const srv = srvChalMap.get(c.id);
    if (!srv) return true;
    return Date.parse(c.updatedAt || c.createdAt || 0) > Date.parse(srv.updatedAt || srv.createdAt || 0);
  });

  if (missingTips.length === 0 && missingOrNewerChallenges.length === 0) {
    saveCopilotBackup(email, { tipChecks: serverTips, challenges: serverChallenges });
    return null;
  }

  return {
    tipChecks: missingTips,
    challenges: missingOrNewerChallenges,
  };
}
