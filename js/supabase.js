// =========================================================================
// Supabase Cloud Backend & Account Isolation Helpers
// (계정은 @biblemem.local 도메인, 테이블은 bible_mem_* 로 기도노트와 완전 분리)
// =========================================================================

// Supabase Cloud Backend (계정은 @biblemem.local 도메인, 테이블은 bible_mem_* 로 기도노트와 완전 분리)
const SUPABASE_URL = 'https://vcuwgaspweevhxuylabt.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Ot6QP2hHEktuMgwDQ1J5yQ_Pbx1dp6K';
const BIBLE_MEM_EMAIL_DOMAIN = 'biblemem.local';
const ADMIN_USERNAME = '임한섭';

const supabaseClient = (window.supabase && typeof window.supabase.createClient === 'function')
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        storageKey: 'bible_mem_sb_auth_v1'
      }
    })
  : null;

// 순수 JS SHA-256 (http/https/file 환경 무관하게 한글·영문 아이디를 동일한 RFC 이메일로 변환)
function sha256Hex(str) {
  const bytes = new TextEncoder().encode(str);
  const K = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const bitLen = bytes.length * 8;
  const padLen = ((bytes.length + 9 + 63) >> 6) << 6;
  const msg = new Uint8Array(padLen);
  msg.set(bytes);
  msg[bytes.length] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(padLen - 4, bitLen >>> 0, false);
  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i-15], 7) ^ rotr(W[i-15], 18) ^ (W[i-15] >>> 3);
      const s1 = rotr(W[i-2], 17) ^ rotr(W[i-2], 19) ^ (W[i-2] >>> 10);
      W[i] = (W[i-16] + s0 + W[i-7] + s1) >>> 0;
    }
    let [a,b,c,d,e,f,g,h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H = H.map((v, idx) => (v + [a,b,c,d,e,f,g,h][idx]) >>> 0);
  }
  return H.map(v => v.toString(16).padStart(8, '0')).join('');
}

function usernameToIsolatedEmail(username) {
  const normalized = (username || '').trim().toLowerCase();
  return `u_${sha256Hex('biblemem:' + normalized).slice(0, 32)}@${BIBLE_MEM_EMAIL_DOMAIN}`;
}


async function pushCloudUserDataNow() {
  if (!supabaseClient || !state.currentUserId || !state.currentUser) return false;
  if (cloudSyncTimer) {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
  }
  pendingCloudSync = false;
  state.syncStatus = 'syncing';
  updateSyncStatusUI();

  try {
    const nowIso = new Date().toISOString();
    const totalXp = state.machine?.totalXp || 0;
    const lvInfo = getMachineLevelInfo(totalXp);
    const totalSubmitted = state.stats?.totalSubmitted || 0;

    const [dataRes, profRes] = await Promise.all([
      supabaseClient.from('bible_mem_user_data').upsert({
        user_id: state.currentUserId,
        custom_chapters: state.customChapters,
        progress: state.progress,
        wrong_notes: state.wrongNotes,
        study_logs: state.studyLogs,
        exam_logs: state.examLogs,
        completion_counts: state.completionCounts,
        machine: state.machine,
        daily_mission: state.dailyMission,
        stats: state.stats,
        updated_at: nowIso
      }, { onConflict: 'user_id' }),
      supabaseClient.from('bible_mem_profiles').upsert({
        user_id: state.currentUserId,
        username: state.currentUser,
        total_xp: totalXp,
        level: lvInfo.level,
        total_submitted: totalSubmitted,
        updated_at: nowIso
      }, { onConflict: 'user_id' })
    ]);

    if (dataRes.error) throw dataRes.error;
    if (profRes.error) throw profRes.error;

    state.syncStatus = 'synced';
    state.lastSyncedAt = Date.now();
    updateSyncStatusUI();
    return true;
  } catch (err) {
    console.warn('Supabase sync error:', err);
    state.syncStatus = 'error';
    updateSyncStatusUI();
    return false;
  }
}

function scheduleCloudSync() {
  if (!supabaseClient || !state.currentUserId) return;
  pendingCloudSync = true;
  if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(() => {
    pushCloudUserDataNow();
  }, 600);
}

async function fetchCloudUserData(userId, fallbackUsername) {
  if (!supabaseClient || !userId) return;
  state.syncStatus = 'syncing';
  updateSyncStatusUI();
  try {
    const [dataRes, profRes] = await Promise.all([
      supabaseClient.from('bible_mem_user_data').select('*').eq('user_id', userId).maybeSingle(),
      supabaseClient.from('bible_mem_profiles').select('username, is_dormant').eq('user_id', userId).maybeSingle()
    ]);

    if (profRes.data && profRes.data.username) {
      state.currentUser = profRes.data.username;
      state.isDormant = Boolean(profRes.data.is_dormant);
    } else {
      if (fallbackUsername) state.currentUser = fallbackUsername;
      state.isDormant = false;
    }

    if (dataRes.data) {
      const cloudData = {
        customChapters: dataRes.data.custom_chapters || [],
        progress: dataRes.data.progress || {},
        wrongNotes: dataRes.data.wrong_notes || [],
        studyLogs: dataRes.data.study_logs || [],
        examLogs: dataRes.data.exam_logs || [],
        completionCounts: dataRes.data.completion_counts || {},
        machine: dataRes.data.machine || { totalXp: 0, xpByMode: { copy: 0, blank: 0, recite: 0, exam: 0, mission: 0 }, recentLogs: [] },
        dailyMission: dataRes.data.daily_mission || { date: '', perfectExamCount: 0, perfectExams: [], rewardClaimed: false, completedDays: [] },
        stats: dataRes.data.stats || { totalSubmitted: 0, monthlySubmitted: {} }
      };
      applyUserDataToState(cloudData);
      safeSetStorage(STORAGE_KEYS.USER_DATA_PREFIX + userId, cloudData);
      state.syncStatus = 'synced';
      state.lastSyncedAt = Date.now();
      updateSyncStatusUI();
    } else if (!dataRes.error) {
      // 최초 생성 계정: 빈 데이터를 클라우드에 초기화
      await pushCloudUserDataNow();
    } else {
      throw dataRes.error;
    }
  } catch (err) {
    console.warn('Supabase load error:', err);
    state.syncStatus = 'error';
    updateSyncStatusUI();
  }
}

async function fetchCloudLeaderboard(shouldRender = true) {
  if (!supabaseClient) return;
  state.isLoadingLeaderboard = true;
  state.leaderboardError = false;
  try {
    const { data, error } = await supabaseClient
      .from('bible_mem_profiles')
      .select('user_id, username, total_xp, level, total_submitted, is_dormant')
      .eq('is_dormant', false)
      .order('level', { ascending: false })
      .order('total_xp', { ascending: false })
      .limit(100);
    if (error) throw error;
    state.cloudLeaderboard = Array.isArray(data) ? data : [];
  } catch (err) {
    console.warn('Leaderboard fetch error:', err);
    state.leaderboardError = true;
  } finally {
    state.isLoadingLeaderboard = false;
    if (shouldRender && state.mode === 'ranking') {
      renderRankingView();
    }
  }
}

