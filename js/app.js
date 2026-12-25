// =========================================================================
// 2. IndexedDB Cache & Universal Bible JSON Normalizer
// =========================================================================
const DB_NAME = 'BibleMemorizeDB_v1';
const DB_STORE = 'bibleData';

function openBibleDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('IndexedDB not supported'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadBibleFromDB() {
  try {
    const db = await openBibleDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get('krv_full');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    return null;
  }
}

async function saveBibleToDB(normalizedData) {
  try {
    const db = await openBibleDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      const req = tx.objectStore(DB_STORE).put(normalizedData, 'krv_full');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (e) {}
}

async function clearBibleDB() {
  try {
    const db = await openBibleDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      const req = tx.objectStore(DB_STORE).delete('krv_full');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (e) {}
}

function findBookIdxByName(name) {
  if (typeof name === 'number') {
    return name >= 1 && name <= 66 ? name - 1 : -1;
  }
  const clean = String(name || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!clean) return -1;
  return BIBLE_BOOKS.findIndex(b =>
    b.ko.replace(/\s+/g, '') === clean ||
    b.abbr.toLowerCase() === clean ||
    b.en.toLowerCase().replace(/\s+/g, '') === clean
  );
}

function normalizeBibleJson(raw) {
  const result = {};
  if (!raw) return null;

  const setVerse = (bIdx, chap, verseNum, text) => {
    if (bIdx < 0 || bIdx >= 66) return;
    const c = Number(chap);
    const v = Number(verseNum);
    if (!c || !v || !text) return;
    if (!result[bIdx]) result[bIdx] = {};
    if (!result[bIdx][c]) result[bIdx][c] = [];
    result[bIdx][c][v - 1] = String(text).trim();
  };

  if (Array.isArray(raw)) {
    if (raw.length > 100 && raw[0] && (raw[0].verse !== undefined || raw[0].v !== undefined || raw[0].text !== undefined || raw[0].content !== undefined)) {
      raw.forEach(item => {
        const bKey = item.book ?? item.book_name ?? item.bookName ?? item.b ?? item.book_id;
        const bIdx = findBookIdxByName(bKey);
        const c = item.chapter ?? item.c ?? item.chap;
        const v = item.verse ?? item.v ?? item.sec;
        const t = item.text ?? item.content ?? item.t ?? item.verse_text;
        setVerse(bIdx, c, v, t);
      });
    } else {
      raw.forEach((bookObj, idx) => {
        if (!bookObj) return;
        const bIdx = bookObj.name || bookObj.book || bookObj.book_name || bookObj.title
          ? findBookIdxByName(bookObj.name || bookObj.book || bookObj.book_name || bookObj.title)
          : idx;
        const targetIdx = bIdx >= 0 ? bIdx : idx;
        const chapters = bookObj.chapters || bookObj.chapter || bookObj;
        if (Array.isArray(chapters)) {
          chapters.forEach((chObj, cIdx) => {
            if (Array.isArray(chObj)) {
              chObj.forEach((txt, vIdx) => setVerse(targetIdx, cIdx + 1, vIdx + 1, typeof txt === 'object' ? (txt.text || txt.content) : txt));
            } else if (chObj && typeof chObj === 'object') {
              const cNum = chObj.chapter || chObj.num || (cIdx + 1);
              const verses = chObj.verses || chObj.list || chObj;
              if (Array.isArray(verses)) {
                verses.forEach((vObj, vIdx) => {
                  if (typeof vObj === 'string') setVerse(targetIdx, cNum, vIdx + 1, vObj);
                  else if (vObj) setVerse(targetIdx, cNum, vObj.verse || vObj.v || (vIdx + 1), vObj.text || vObj.content || vObj.t);
                });
              } else if (typeof verses === 'object') {
                Object.entries(verses).forEach(([vKey, vVal]) => setVerse(targetIdx, cNum, vKey, vVal));
              }
            }
          });
        } else if (chapters && typeof chapters === 'object') {
          Object.entries(chapters).forEach(([cKey, cVal]) => {
            if (Array.isArray(cVal)) {
              cVal.forEach((txt, vIdx) => setVerse(targetIdx, cKey, vIdx + 1, txt));
            } else if (cVal && typeof cVal === 'object') {
              Object.entries(cVal).forEach(([vKey, vVal]) => setVerse(targetIdx, cKey, vKey, vVal));
            }
          });
        }
      });
    }
  } else if (typeof raw === 'object') {
    if (Array.isArray(raw.books)) return normalizeBibleJson(raw.books);
    if (raw.data && typeof raw.data === 'object') return normalizeBibleJson(raw.data);

    const keys = Object.keys(raw);
    if (keys.length > 500) {
      keys.forEach(k => {
        const m = k.match(/^([^\d:]+?)\s*(\d+):(\d+)$/);
        if (m) {
          const bIdx = findBookIdxByName(m[1]);
          setVerse(bIdx, m[2], m[3], raw[k]);
        }
      });
    } else {
      keys.forEach(bKey => {
        const bIdx = findBookIdxByName(bKey);
        if (bIdx < 0) return;
        const bookVal = raw[bKey];
        if (Array.isArray(bookVal)) {
          bookVal.forEach((chVal, cIdx) => {
            if (Array.isArray(chVal)) {
              chVal.forEach((txt, vIdx) => setVerse(bIdx, cIdx + 1, vIdx + 1, txt));
            } else if (chVal && typeof chVal === 'object') {
              Object.entries(chVal).forEach(([vKey, vVal]) => setVerse(bIdx, cIdx + 1, vKey, vVal));
            }
          });
        } else if (bookVal && typeof bookVal === 'object') {
          Object.entries(bookVal).forEach(([cKey, chVal]) => {
            if (Array.isArray(chVal)) {
              chVal.forEach((txt, vIdx) => setVerse(bIdx, cKey, vIdx + 1, txt));
            } else if (chVal && typeof chVal === 'object') {
              Object.entries(chVal).forEach(([vKey, vVal]) => setVerse(bIdx, cKey, vKey, vVal));
            }
          });
        }
      });
    }
  }

  let chapterCount = 0;
  Object.keys(result).forEach(bIdx => {
    Object.keys(result[bIdx]).forEach(cNum => {
      result[bIdx][cNum] = result[bIdx][cNum].filter(v => typeof v === 'string' && v.length > 0);
      if (result[bIdx][cNum].length > 0) chapterCount++;
    });
  });

  return chapterCount > 0 ? { books: result, chapterCount } : null;
}

// =========================================================================
// 3. State & Storage Helpers
// =========================================================================
const STORAGE_KEYS = {
  THEME: 'bible_mem_theme_v1',
  DISPLAY_SETTINGS: 'bible_mem_display_v1',
  CUSTOM_LISTS: 'bible_mem_custom_lists_v1',
  PROGRESS: 'bible_mem_progress_v1',
  BLANK_PERCENT: 'bible_mem_blank_pct_v1',
  WRONG_NOTES: 'bible_mem_wrong_notes_v1',
  STUDY_LOGS: 'bible_mem_study_logs_v1',
  EXAM_LOGS: 'bible_mem_exam_logs_v1',
  COMPLETION_COUNTS: 'bible_mem_completion_counts_v1',
  MACHINE: 'bible_mem_machine_v1',
  DAILY_MISSION: 'bible_mem_daily_mission_v1',
  USER_DATA_PREFIX: 'bible_mem_udata_v1_'
};

function getCurrentMonthStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}


function safeGetStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function safeSetStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
}

const state = {
  currentUser: null,
  currentUserId: null,
  authMode: 'login', // 'login' | 'signup'
  cloudLeaderboard: null,
  isLoadingLeaderboard: false,
  leaderboardError: false,
  isDormant: false,
  syncStatus: 'idle', // 'idle' | 'syncing' | 'synced' | 'error'
  lastSyncedAt: null,

  stats: { totalSubmitted: 0, monthlySubmitted: {}, currentStreak: 0, maxStreak: 0 },
  customChapters: [],
  selectedCategory: CATEGORY_CHAPTER,
  selectedBookIdx: 18, // 시편
  selectedFullChapterNum: 23, // 23편
  selectedChapterId: '',
  fullBibleData: null,
  isFetchingBible: false,
  mode: 'copy', // 'copy' | 'blank' | 'recite' | 'wrongnote' | 'studylog' | 'ranking'
  verseIndex: 0,
  orderType: 'sequential', // 'sequential' | 'random'
  sessionActive: false,
  sessionCompleted: false,
  awaitingNextAfterPass: false,
  lastPassedAt: 0,
  sessionQueue: [],
  sessionPos: 0,
  sessionPassedSet: new Set(),
  sessionVerseResults: {},
  sessionStartTime: null,
  currentSessionLogId: null,
  completionCounts: {},
  machine: { totalXp: 0, xpByMode: { copy: 0, blank: 0, recite: 0, exam: 0, mission: 0 }, recentLogs: [] },
  previewTierIdx: null,
  dailyMission: { date: '', perfectExamCount: 0, perfectExams: [], rewardClaimed: false, completedDays: [] },
  blankPercent: safeGetStorage(STORAGE_KEYS.BLANK_PERCENT, 10),
  blankRefOnly: false,
  blankIndices: [],
  progress: {},
  wrongNotes: [],
  studyLogs: [],
  selectedWrongNoteIds: new Set(),
  selectedStudyLogIds: new Set(),
  examLogs: [],
  selectedExamLogIds: new Set(),
  examStartTime: null,
  examTimerId: null,
  examContextKey: '',
  examSubmitted: false,
  hintShown: false,
  darkMode: safeGetStorage(STORAGE_KEYS.THEME, false),
  displaySettings: safeGetStorage(STORAGE_KEYS.DISPLAY_SETTINGS, {
    sysSize: 16,
    sysFont: "'Inter', 'Noto Sans KR', sans-serif",
    scriptureSize: 20,
    scriptureFont: "'Noto Serif KR', Georgia, serif"
  })
};

let cloudSyncTimer = null;
let pendingCloudSync = false;

function getEmptyUserData() {
  return {
    customChapters: [],
    progress: {},
    wrongNotes: [],
    studyLogs: [],
    examLogs: [],
    completionCounts: {},
    machine: { totalXp: 0, xpByMode: { copy: 0, blank: 0, recite: 0, exam: 0, mission: 0 }, recentLogs: [] },
    dailyMission: { date: '', perfectExamCount: 0, perfectExams: [], rewardClaimed: false, completedDays: [] },
    stats: { totalSubmitted: 0, monthlySubmitted: {} }
  };
}

function applyUserDataToState(udata) {
  const src = udata || getEmptyUserData();
  state.customChapters = Array.isArray(src.customChapters) ? src.customChapters : [];
  state.progress = (src.progress && typeof src.progress === 'object') ? src.progress : {};
  state.wrongNotes = Array.isArray(src.wrongNotes) ? src.wrongNotes : [];
  state.studyLogs = Array.isArray(src.studyLogs) ? src.studyLogs : [];
  state.examLogs = Array.isArray(src.examLogs) ? src.examLogs : [];
  state.completionCounts = (src.completionCounts && typeof src.completionCounts === 'object') ? src.completionCounts : {};
  state.machine = (src.machine && typeof src.machine === 'object')
    ? src.machine
    : { totalXp: 0, xpByMode: { copy: 0, blank: 0, recite: 0, exam: 0, mission: 0 }, recentLogs: [] };
  state.dailyMission = (src.dailyMission && typeof src.dailyMission === 'object')
    ? src.dailyMission
    : { date: '', perfectExamCount: 0, perfectExams: [], rewardClaimed: false, completedDays: [] };
  state.stats = (src.stats && typeof src.stats === 'object')
    ? src.stats
    : { totalSubmitted: 0, monthlySubmitted: {} };
  state.selectedWrongNoteIds.clear();
  state.selectedStudyLogIds.clear();
  state.selectedExamLogIds.clear();
  ensureTodayDailyMission();
}

function updateSyncStatusUI() {
  const el = document.getElementById('profileSyncStatus');
  if (!el) return;
  if (state.syncStatus === 'syncing') {
    el.textContent = '클라우드 동기화 중...';
    el.className = 'text-amber-700 dark:text-amber-300 font-medium';
  } else if (state.syncStatus === 'synced') {
    const t = state.lastSyncedAt ? new Date(state.lastSyncedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    el.textContent = t ? `클라우드 동기화됨 (${t})` : '클라우드 동기화됨';
    el.className = 'text-emerald-700 dark:text-emerald-400 font-medium';
  } else if (state.syncStatus === 'error') {
    el.textContent = '클라우드 동기화 오류 (기기에 임시 저장됨)';
    el.className = 'text-red-600 dark:text-red-400 font-medium';
  } else {
    el.textContent = '클라우드 동기화 대기 중';
    el.className = 'text-stone-500 dark:text-stone-400';
  }
}

function loadActiveUserData() {
  if (state.currentUserId) {
    const udata = safeGetStorage(STORAGE_KEYS.USER_DATA_PREFIX + state.currentUserId, null) || getEmptyUserData();
    applyUserDataToState(udata);
  } else {
    applyUserDataToState({
      customChapters: safeGetStorage(STORAGE_KEYS.CUSTOM_LISTS, []),
      progress: safeGetStorage(STORAGE_KEYS.PROGRESS, {}),
      wrongNotes: safeGetStorage(STORAGE_KEYS.WRONG_NOTES, []),
      studyLogs: safeGetStorage(STORAGE_KEYS.STUDY_LOGS, []),
      examLogs: safeGetStorage(STORAGE_KEYS.EXAM_LOGS, []),
      completionCounts: safeGetStorage(STORAGE_KEYS.COMPLETION_COUNTS, {}),
      machine: safeGetStorage(STORAGE_KEYS.MACHINE, { totalXp: 0, xpByMode: { copy: 0, blank: 0, recite: 0, exam: 0, mission: 0 }, recentLogs: [] }),
      dailyMission: safeGetStorage(STORAGE_KEYS.DAILY_MISSION, { date: '', perfectExamCount: 0, perfectExams: [], rewardClaimed: false, completedDays: [] }),
      stats: safeGetStorage('bible_mem_guest_stats_v1', { totalSubmitted: 0, monthlySubmitted: {} })
    });
  }
}

function snapshotCurrentUserData() {
  return {
    customChapters: state.customChapters,
    progress: state.progress,
    wrongNotes: state.wrongNotes,
    studyLogs: state.studyLogs,
    examLogs: state.examLogs,
    completionCounts: state.completionCounts,
    machine: state.machine,
    dailyMission: state.dailyMission,
    stats: state.stats
  };
}


function persistActiveUserData() {
  if (state.currentUserId) {
    safeSetStorage(STORAGE_KEYS.USER_DATA_PREFIX + state.currentUserId, snapshotCurrentUserData());
    scheduleCloudSync();
  } else {
    safeSetStorage(STORAGE_KEYS.CUSTOM_LISTS, state.customChapters);
    safeSetStorage(STORAGE_KEYS.PROGRESS, state.progress);
    safeSetStorage(STORAGE_KEYS.WRONG_NOTES, state.wrongNotes);
    safeSetStorage(STORAGE_KEYS.STUDY_LOGS, state.studyLogs);
    safeSetStorage(STORAGE_KEYS.EXAM_LOGS, state.examLogs);
    safeSetStorage(STORAGE_KEYS.COMPLETION_COUNTS, state.completionCounts);
    safeSetStorage(STORAGE_KEYS.MACHINE, state.machine);
    safeSetStorage(STORAGE_KEYS.DAILY_MISSION, state.dailyMission);
    safeSetStorage('bible_mem_guest_stats_v1', state.stats);
  }
}

function getCategories() {
  const cats = [...DEFAULT_CATEGORIES];
  state.customChapters.forEach(ch => {
    if (!cats.includes(ch.category)) cats.push(ch.category);
  });
  return cats;
}

function normalizeVerseItem(v) {
  if (typeof v === 'string') {
    return { book: '', chapter: '', verseNum: '', text: v };
  }
  return {
    book: String(v.book || '').trim(),
    chapter: String(v.chapter || '').trim(),
    verseNum: String(v.verseNum || '').trim(),
    text: String(v.text || '').trim()
  };
}

function getCurrentChapter() {
  if (state.selectedCategory === CATEGORY_CHAPTER) {
    const book = BIBLE_BOOKS[state.selectedBookIdx];
    const chNum = state.selectedFullChapterNum;
    const unit = book.ko === '시편' ? '편' : '장';
    const id = `full-${state.selectedBookIdx}-${chNum}`;

    if (state.fullBibleData && state.fullBibleData.books[state.selectedBookIdx] && state.fullBibleData.books[state.selectedBookIdx][chNum]) {
      const verses = state.fullBibleData.books[state.selectedBookIdx][chNum].map(t => normalizeVerseItem(t));
      return {
        id,
        category: CATEGORY_CHAPTER,
        title: `${book.ko} ${chNum}${unit} (1~${verses.length}절)`,
        verses,
        isLoaded: true,
        isEmptyCustom: false,
        requiresRef: false
      };
    }

    const builtinMatch = BUILTIN_CHAPTERS.find(b => b.bookIdx === state.selectedBookIdx && b.chapterNum === chNum);
    if (builtinMatch) {
      return {
        ...builtinMatch,
        category: CATEGORY_CHAPTER,
        verses: builtinMatch.verses.map(t => normalizeVerseItem(t)),
        isLoaded: true,
        isEmptyCustom: false,
        requiresRef: false
      };
    }

    return {
      id,
      category: CATEGORY_CHAPTER,
      title: `${book.ko} ${chNum}${unit}`,
      verses: [],
      isLoaded: false,
      isEmptyCustom: false,
      requiresRef: false
    };
  }

  // Non-chapter categories: 성구 암송, 참빛 암송, 사무엘학교 암송(내장), 또는 사용자 목록
  const inCat = [...BUILTIN_MEMORIZE_LISTS, ...state.customChapters].filter(c => c.category === state.selectedCategory);
  if (inCat.length === 0) {
    return {
      id: '',
      category: state.selectedCategory,
      title: state.selectedCategory,
      verses: [],
      isLoaded: false,
      isEmptyCustom: true,
      requiresRef: true
    };
  }

  const found = inCat.find(c => c.id === state.selectedChapterId) || inCat[0];
  state.selectedChapterId = found.id;
  return {
    ...found,
    verses: found.verses.map(v => normalizeVerseItem(v)),
    isLoaded: true,
    isEmptyCustom: false,
    requiresRef: true
  };
}

function getCurrentVerseObj() {
  const ch = getCurrentChapter();
  return ch.verses[state.verseIndex] || { book: '', chapter: '', verseNum: '', text: '' };
}

function getCurrentVerse() {
  return getCurrentVerseObj().text;
}

function getPassedSet(chapterId, mode) {
  return (state.progress[chapterId] && state.progress[chapterId][mode]) || [];
}

function markVersePassed(chapterId, mode, idx) {
  if (!state.progress[chapterId]) {
    state.progress[chapterId] = { copy: [], blank: [], recite: [] };
  }
  if (!state.progress[chapterId][mode].includes(idx)) {
    state.progress[chapterId][mode].push(idx);
    persistActiveUserData();
  }
}

// =========================================================================
// 4. Strict Comparison, Reference Matching & LCS Diff
// =========================================================================
function stripSpaces(str) {
  return (str || '').normalize('NFC').replace(/\s+/g, '');
}

function normalizeRieulJiForGrade(str) {
  // 1961 개역한글 판본 내 혼용(할지/할찌, 을지/을찌, 말지/말찌 등) 허용:
  // 앞 글자가 ㄹ 받침(종성 인덱스 8)일 때 바로 뒤 '찌'를 '지'로 통일하여 비교
  const s = stripSpaces(str);
  if (!s || !s.includes('찌')) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '찌' && i > 0) {
      const prevCode = s.charCodeAt(i - 1);
      if (prevCode >= 0xAC00 && prevCode <= 0xD7A3 && (prevCode - 0xAC00) % 28 === 8) {
        out += '지';
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function matchBookName(inputBook, targetBook) {
  const a = stripSpaces(inputBook);
  const b = stripSpaces(targetBook);
  if (!a || !b) return a === b;
  const idxA = findBookIdxByName(a);
  const idxB = findBookIdxByName(b);
  if (idxA >= 0 && idxB >= 0) return idxA === idxB;
  return a.toLowerCase() === b.toLowerCase();
}

function matchChapterNum(inputChap, targetChap) {
  const norm = (v) => {
    const raw = stripSpaces(String(v || '')).replace(/(장|편)$/, '');
    return /^\d+$/.test(raw) ? String(Number(raw)) : raw;
  };
  return norm(inputChap) === norm(targetChap);
}

function matchVerseNum(inputV, targetV) {
  const norm = (v) => {
    const raw = stripSpaces(String(v || '')).replace(/절$/, '');
    return /^\d+$/.test(raw) ? String(Number(raw)) : raw;
  };
  return norm(inputV) === norm(targetV);
}

function formatRefDisplay(vObj) {
  if (!vObj || !vObj.book) return '';
  const unit = vObj.book === '시편' || vObj.book === '시' ? '편' : '장';
  const chapPart = vObj.chapter ? `${vObj.chapter}${unit}` : '';
  const versePart = vObj.verseNum ? `${vObj.verseNum}절` : '';
  return [vObj.book, chapPart, versePart].filter(Boolean).join(' ');
}

function getEffectiveRefObj(ch, vObj, verseIdx) {
  if (ch.category === CATEGORY_CHAPTER) {
    const b = BIBLE_BOOKS[state.selectedBookIdx];
    return {
      book: b ? b.ko : '',
      chapter: String(state.selectedFullChapterNum),
      verseNum: String(verseIdx + 1)
    };
  }
  return {
    book: vObj.book || '',
    chapter: vObj.chapter ? String(vObj.chapter) : '',
    verseNum: vObj.verseNum ? String(vObj.verseNum) : ''
  };
}

function formatVerseHeading(ch, vObj, verseIdx) {
  if (ch.requiresRef) {
    const refStr = formatRefDisplay(vObj);
    return refStr ? `${verseIdx + 1}번 · ${refStr}` : `${verseIdx + 1}번 구절`;
  }
  return `${verseIdx + 1}절`;
}

function computeCharDiff(targetStr, inputStr) {
  const a = normalizeRieulJiForGrade(targetStr);
  const b = normalizeRieulJiForGrade(inputStr);
  const m = a.length;
  const n = b.length;

  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = dp[i - 1][j] >= dp[i][j - 1] ? dp[i - 1][j] : dp[i][j - 1];
      }
    }
  }

  const targetMatched = new Array(m).fill(false);
  const inputMatched = new Array(n).fill(false);
  let i = m, j = n;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      targetMatched[i - 1] = true;
      inputMatched[j - 1] = true;
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }

  return {
    isExact: a === b,
    targetNoSpace: a,
    inputNoSpace: b,
    targetMatched,
    inputMatched
  };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderTargetWithRedErrors(targetStr, targetMatched) {
  let noSpaceIdx = 0;
  let html = '';
  for (let k = 0; k < targetStr.length; k++) {
    const ch = targetStr[k];
    if (/\s/.test(ch)) {
      html += ' ';
    } else {
      const ok = targetMatched[noSpaceIdx++];
      if (ok) {
        html += `<span class="text-stone-800 dark:text-stone-200">${escapeHtml(ch)}</span>`;
      } else {
        html += `<span class="bg-red-100 dark:bg-red-900/60 text-red-700 dark:text-red-300 font-bold px-0.5 rounded border-b-2 border-red-500">${escapeHtml(ch)}</span>`;
      }
    }
  }
  return html;
}

function renderInputWithRedErrors(inputStr, inputMatched) {
  let noSpaceIdx = 0;
  let html = '';
  for (let k = 0; k < inputStr.length; k++) {
    const ch = inputStr[k];
    if (/\s/.test(ch)) {
      html += ' ';
    } else {
      const ok = inputMatched[noSpaceIdx++];
      if (ok) {
        html += `<span class="text-stone-700 dark:text-stone-300">${escapeHtml(ch)}</span>`;
      } else {
        html += `<span class="bg-red-100 dark:bg-red-950/80 text-red-600 dark:text-red-400 font-bold line-through px-0.5 rounded">${escapeHtml(ch)}</span>`;
      }
    }
  }
  return html || '<span class="text-stone-400 italic">(입력 없음)</span>';
}

// =========================================================================
// 5. Blank Generation Logic
// =========================================================================
function generateBlankIndices() {
  const verse = getCurrentVerse().trim();
  const words = verse ? verse.split(/\s+/) : [];
  if (words.length === 0) {
    state.blankIndices = [];
    return;
  }
  const pct = Math.max(1, Math.min(100, Number(state.blankPercent) || 10));
  const count = Math.max(1, Math.round(words.length * (pct / 100)));
  const indices = words.map((_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  state.blankIndices = indices.slice(0, count).sort((a, b) => a - b);
}

// =========================================================================
// 6. DOM Elements
// =========================================================================
const els = {
  openAuthModalBtn: document.getElementById('openAuthModalBtn'),
  headerAuthLabel: document.getElementById('headerAuthLabel'),
  authModal: document.getElementById('authModal'),
  authModalTitle: document.getElementById('authModalTitle'),
  closeAuthModalBtn: document.getElementById('closeAuthModalBtn'),
  authLoggedOutView: document.getElementById('authLoggedOutView'),
  authLoggedInView: document.getElementById('authLoggedInView'),
  authTabLogin: document.getElementById('authTabLogin'),
  authTabSignup: document.getElementById('authTabSignup'),
  authForm: document.getElementById('authForm'),
  authUsernameInput: document.getElementById('authUsernameInput'),
  authPasswordInput: document.getElementById('authPasswordInput'),
  authPasswordConfirmWrap: document.getElementById('authPasswordConfirmWrap'),
  authPasswordConfirmInput: document.getElementById('authPasswordConfirmInput'),
  authErrorMsg: document.getElementById('authErrorMsg'),
  authSubmitBtn: document.getElementById('authSubmitBtn'),
  profileUsername: document.getElementById('profileUsername'),
  profileTotalBadge: document.getElementById('profileTotalBadge'),
  profileAllCount: document.getElementById('profileAllCount'),
  profileMonthCount: document.getElementById('profileMonthCount'),
  logoutBtn: document.getElementById('logoutBtn'),
  rankingSection: document.getElementById('rankingSection'),
  myRankSummaryCard: document.getElementById('myRankSummaryCard'),
  rankingList: document.getElementById('rankingList'),
  openSettingsModalBtn: document.getElementById('openSettingsModalBtn'),
  closeSettingsModalBtn: document.getElementById('closeSettingsModalBtn'),
  settingsModal: document.getElementById('settingsModal'),
  sysFontSizeSlider: document.getElementById('sysFontSizeSlider'),
  sysFontSizeValue: document.getElementById('sysFontSizeValue'),
  sysFontSelect: document.getElementById('sysFontSelect'),
  scriptureFontSizeSlider: document.getElementById('scriptureFontSizeSlider'),
  scriptureFontSizeValue: document.getElementById('scriptureFontSizeValue'),
  scriptureFontSelect: document.getElementById('scriptureFontSelect'),
  resetDisplaySettingsBtn: document.getElementById('resetDisplaySettingsBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  themeLabel: document.getElementById('themeLabel'),
  categorySelect: document.getElementById('categorySelect'),
  fullBibleSelectors: document.getElementById('fullBibleSelectors'),
  bookSelect: document.getElementById('bookSelect'),
  fullChapterSelect: document.getElementById('fullChapterSelect'),
  customChapterSelectorWrap: document.getElementById('customChapterSelectorWrap'),
  chapterSelect: document.getElementById('chapterSelect'),
  emptyCustomNotice: document.getElementById('emptyCustomNotice'),
  emptyCustomTitle: document.getElementById('emptyCustomTitle'),
  emptyAddCustomBtn: document.getElementById('emptyAddCustomBtn'),
  bibleDataNotice: document.getElementById('bibleDataNotice'),
  bibleNoticeTitle: document.getElementById('bibleNoticeTitle'),
  retryFetchBibleBtn: document.getElementById('retryFetchBibleBtn'),
  bannerBibleJsonInput: document.getElementById('bannerBibleJsonInput'),
  switchToBuiltinBtn: document.getElementById('switchToBuiltinBtn'),
  modeTabs: document.querySelectorAll('.mode-tab'),
  blankSettingsBar: document.getElementById('blankSettingsBar'),
  blankPercentSlider: document.getElementById('blankPercentSlider'),
  blankPercentInput: document.getElementById('blankPercentInput'),
  blankRefOnlyBtn: document.getElementById('blankRefOnlyBtn'),
  blankHelpText: document.getElementById('blankHelpText'),
  presetBtns: document.querySelectorAll('.preset-btn'),
  reshuffleBlanksBtn: document.getElementById('reshuffleBlanksBtn'),
  verseNavRow: document.getElementById('verseNavRow'),
  sessionOrderControls: document.getElementById('sessionOrderControls'),
  orderSeqBtn: document.getElementById('orderSeqBtn'),
  orderRandBtn: document.getElementById('orderRandBtn'),
  sessionActiveStatus: document.getElementById('sessionActiveStatus'),
  sessionStatusBadge: document.getElementById('sessionStatusBadge'),
  restartActiveSessionBtn: document.getElementById('restartActiveSessionBtn'),
  stopActiveSessionBtn: document.getElementById('stopActiveSessionBtn'),
  sessionIdleCard: document.getElementById('sessionIdleCard'),
  sessionIdleTitle: document.getElementById('sessionIdleTitle'),
  sessionIdleDesc: document.getElementById('sessionIdleDesc'),
  idleStartBtn: document.getElementById('idleStartBtn'),
  sessionCompleteCard: document.getElementById('sessionCompleteCard'),
  sessionCompleteTitle: document.getElementById('sessionCompleteTitle'),
  sessionCompleteSummary: document.getElementById('sessionCompleteSummary'),
  sessionQuitBtn: document.getElementById('sessionQuitBtn'),
  sessionRestartBtn: document.getElementById('sessionRestartBtn'),
  completionSummaryBody: document.getElementById('completionSummaryBody'),
  practiceCard: document.getElementById('practiceCard'),
  currentChapterBadge: document.getElementById('currentChapterBadge'),
  currentVerseHeading: document.getElementById('currentVerseHeading'),
  versePassedBadge: document.getElementById('versePassedBadge'),
  chapterProgressSummary: document.getElementById('chapterProgressSummary'),
  progressCountText: document.getElementById('progressCountText'),
  resetProgressBtn: document.getElementById('resetProgressBtn'),
  copyDisplayArea: document.getElementById('copyDisplayArea'),
  copyRefDisplay: document.getElementById('copyRefDisplay'),
  copyTargetText: document.getElementById('copyTargetText'),
  blankDisplayArea: document.getElementById('blankDisplayArea'),
  blankTokensContainer: document.getElementById('blankTokensContainer'),
  reciteDisplayArea: document.getElementById('reciteDisplayArea'),
  toggleHintBtn: document.getElementById('toggleHintBtn'),
  reciteHintBox: document.getElementById('reciteHintBox'),
  refInputArea: document.getElementById('refInputArea'),
  refBookInput: document.getElementById('refBookInput'),
  refChapterInput: document.getElementById('refChapterInput'),
  refVerseInput: document.getElementById('refVerseInput'),
  fullInputArea: document.getElementById('fullInputArea'),
  verseInput: document.getElementById('verseInput'),
  voiceInputBtn: document.getElementById('voiceInputBtn'),
  voiceStatusText: document.getElementById('voiceStatusText'),
  blankVoiceBtn: document.getElementById('blankVoiceBtn'),
  prevVerseBtn: document.getElementById('prevVerseBtn'),
  nextVerseBtn: document.getElementById('nextVerseBtn'),
  clearInputBtn: document.getElementById('clearInputBtn'),
  submitBtn: document.getElementById('submitBtn'),
  feedbackArea: document.getElementById('feedbackArea'),
  wrongNoteBadge: document.getElementById('wrongNoteBadge'),
  wrongNoteSection: document.getElementById('wrongNoteSection'),
  wnCategoryFilter: document.getElementById('wnCategoryFilter'),
  wnBookFilter: document.getElementById('wnBookFilter'),
  wnChapterFilter: document.getElementById('wnChapterFilter'),
  wnModeFilter: document.getElementById('wnModeFilter'),
  wnDateFilter: document.getElementById('wnDateFilter'),
  selectAllWrongNotesChk: document.getElementById('selectAllWrongNotesChk'),
  deleteSelectedWrongNotesBtn: document.getElementById('deleteSelectedWrongNotesBtn'),
  deleteSelectedWrongNotesText: document.getElementById('deleteSelectedWrongNotesText'),
  deleteFilteredWrongNotesBtn: document.getElementById('deleteFilteredWrongNotesBtn'),
  wrongNoteList: document.getElementById('wrongNoteList'),
  studyLogSection: document.getElementById('studyLogSection'),
  selectAllStudyLogsChk: document.getElementById('selectAllStudyLogsChk'),
  deleteSelectedStudyLogsBtn: document.getElementById('deleteSelectedStudyLogsBtn'),
  deleteSelectedStudyLogsText: document.getElementById('deleteSelectedStudyLogsText'),
  slCategoryFilter: document.getElementById('slCategoryFilter'),
  slModeFilter: document.getElementById('slModeFilter'),
  slResultFilter: document.getElementById('slResultFilter'),
  slDateFilter: document.getElementById('slDateFilter'),
  studyLogList: document.getElementById('studyLogList'),
  examSection: document.getElementById('examSection'),
  examChapterBadge: document.getElementById('examChapterBadge'),
  examVerseCountBadge: document.getElementById('examVerseCountBadge'),
  examTimerDisplay: document.getElementById('examTimerDisplay'),
  examResetBtn: document.getElementById('examResetBtn'),
  examVersesContainer: document.getElementById('examVersesContainer'),
  examActionBar: document.getElementById('examActionBar'),
  examClearBtn: document.getElementById('examClearBtn'),
  examSubmitBtn: document.getElementById('examSubmitBtn'),
  examResultArea: document.getElementById('examResultArea'),
  examLogSection: document.getElementById('examLogSection'),
  selectAllExamLogsChk: document.getElementById('selectAllExamLogsChk'),
  deleteSelectedExamLogsBtn: document.getElementById('deleteSelectedExamLogsBtn'),
  deleteSelectedExamLogsText: document.getElementById('deleteSelectedExamLogsText'),
  elCategoryFilter: document.getElementById('elCategoryFilter'),
  elDateFilter: document.getElementById('elDateFilter'),
  elScoreMinInput: document.getElementById('elScoreMinInput'),
  elScoreMaxInput: document.getElementById('elScoreMaxInput'),
  examLogList: document.getElementById('examLogList'),
  machineTabLevelBadge: document.getElementById('machineTabLevelBadge'),
  machineSection: document.getElementById('machineSection'),
  machineHeroCard: document.getElementById('machineHeroCard'),
  machineGalleryGrid: document.getElementById('machineGalleryGrid'),
  machineModeStatsGrid: document.getElementById('machineModeStatsGrid'),
  machineXpLogList: document.getElementById('machineXpLogList'),
  missionTabBadge: document.getElementById('missionTabBadge'),
  missionSection: document.getElementById('missionSection'),
  missionHeroCard: document.getElementById('missionHeroCard'),
  missionTodayList: document.getElementById('missionTodayList'),
  missionHistoryCard: document.getElementById('missionHistoryCard'),
  openReadModalBtn: document.getElementById('openReadModalBtn'),
  closeReadModalBtn: document.getElementById('closeReadModalBtn'),
  readModal: document.getElementById('readModal'),
  readModalTitle: document.getElementById('readModalTitle'),
  readModalBody: document.getElementById('readModalBody'),
  openCustomModalBtn: document.getElementById('openCustomModalBtn'),
  closeCustomModalBtn: document.getElementById('closeCustomModalBtn'),
  customModal: document.getElementById('customModal'),
  addCustomForm: document.getElementById('addCustomForm'),
  customCategoryInput: document.getElementById('customCategoryInput'),
  customTitleInput: document.getElementById('customTitleInput'),
  customVerseRows: document.getElementById('customVerseRows'),
  addVerseRowBtn: document.getElementById('addVerseRowBtn'),
  bibleBookSuggestions: document.getElementById('bibleBookSuggestions'),
  customListContainer: document.getElementById('customListContainer'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  importJsonInput: document.getElementById('importJsonInput'),
  toast: document.getElementById('toast'),
  toastMessage: document.getElementById('toastMessage')
};

let toastTimer = null;
function showToast(msg) {
  els.toastMessage.textContent = msg;
  els.toast.classList.remove('hidden');
  els.toast.classList.add('flex');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
    els.toast.classList.remove('flex');
  }, 2800);
}

function showConfirmModal({ title = '확인', message = '', confirmText = '확인', cancelText = '취소', danger = false } = {}) {
  const modal = document.getElementById('confirmModal');
  const titleEl = document.getElementById('confirmModalTitle');
  const msgEl = document.getElementById('confirmModalMessage');
  const okBtn = document.getElementById('confirmModalOkBtn');
  const cancelBtn = document.getElementById('confirmModalCancelBtn');
  if (!modal || !titleEl || !msgEl || !okBtn || !cancelBtn) {
    return Promise.resolve(window.confirm(message || title));
  }

  titleEl.textContent = title;
  msgEl.textContent = message;
  okBtn.textContent = confirmText;
  cancelBtn.textContent = cancelText;
  okBtn.className = danger
    ? 'px-4 py-2 text-xs sm:text-sm font-semibold bg-red-600 hover:bg-red-700 text-white transition'
    : 'px-4 py-2 text-xs sm:text-sm font-semibold bg-amber-700 hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white transition';

  modal.classList.remove('hidden');
  modal.classList.add('flex');
  okBtn.focus();

  return new Promise((resolve) => {
    const cleanup = (result) => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      modal.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };
    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onBackdrop = (e) => { if (e.target === modal) cleanup(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup(false);
      }
    };
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    modal.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey);
  });
}

// =========================================================================
// 7. Fetching & Loading Full Bible Data
// =========================================================================
async function tryFetchFullBible(customUrl) {
  if (state.isFetchingBible) return false;
  state.isFetchingBible = true;

  const urls = customUrl
    ? [customUrl]
    : [
        'https://cdn.jsdelivr.net/gh/bluesaurel/Korean-Bible-1961-KRV@main/bible_1961_krv.json',
        'https://raw.githubusercontent.com/bluesaurel/Korean-Bible-1961-KRV/main/bible_1961_krv.json'
      ];

  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const json = await res.json();
      const normalized = normalizeBibleJson(json);
      if (normalized && normalized.chapterCount > 100) {
        state.fullBibleData = normalized;
        await saveBibleToDB(normalized);
        state.isFetchingBible = false;
        if (state.mode === 'blank') generateBlankIndices();
        renderAll();
        showToast(`개역한글 전체 성경 (${normalized.chapterCount}장) 불러오기 완료!`);
        return true;
      }
    } catch (e) {}
  }

  state.isFetchingBible = false;
  if (customUrl) {
    showToast('외부 성경 데이터를 가져오지 못했습니다. JSON 파일을 직접 불러와 주세요.');
  }
  return false;
}

function handleBibleJsonFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (ev) => {
    try {
      const parsed = JSON.parse(ev.target.result);
      const normalized = normalizeBibleJson(parsed);
      if (!normalized) throw new Error('Invalid format');
      state.fullBibleData = normalized;
      await saveBibleToDB(normalized);
      if (state.mode === 'blank') generateBlankIndices();
      renderAll();
      showToast(`성경 본문 ${normalized.chapterCount}장을 성공적으로 불러왔습니다!`);
    } catch (err) {
      showToast('올바른 개역한글 성경 JSON 파일이 아닙니다.');
    }
  };
  reader.readAsText(file);
}

// =========================================================================
// 8. Render Functions
// =========================================================================
const FONT_OPTIONS = [
  { label: '본고딕 (Noto Sans KR)', value: "'Inter', 'Noto Sans KR', sans-serif" },
  { label: '본명조 (Noto Serif KR)', value: "'Noto Serif KR', Georgia, serif" },
  { label: 'IBM Plex Sans KR', value: "'IBM Plex Sans KR', sans-serif" },
  { label: '나눔고딕 (Nanum Gothic)', value: "'Nanum Gothic', sans-serif" },
  { label: '나눔명조 (Nanum Myeongjo)', value: "'Nanum Myeongjo', serif" },
  { label: '고운돋움 (Gowun Dodum)', value: "'Gowun Dodum', sans-serif" },
  { label: '고운바탕 (Gowun Batang)', value: "'Gowun Batang', serif" },
  { label: '함렛 (Hahmlet)', value: "'Hahmlet', serif" },
  { label: '송명 (Song Myung)', value: "'Song Myung', serif" },
  { label: '고딕 A1 (Gothic A1)', value: "'Gothic A1', sans-serif" },
  { label: '배민 도현체 (Do Hyeon)', value: "'Do Hyeon', sans-serif" },
  { label: '배민 주아체 (Jua)', value: "'Jua', sans-serif" },
  { label: '검은고딕 (Black Han Sans)', value: "'Black Han Sans', sans-serif" },
  { label: '해바라기 (Sunflower)', value: "'Sunflower', sans-serif" },
  { label: '스타일리시 (Stylish)', value: "'Stylish', sans-serif" },
  { label: '구기체 (Gugi)', value: "'Gugi', cursive" },
  { label: '나눔손글씨 펜 (Nanum Pen)', value: "'Nanum Pen Script', cursive" },
  { label: '나눔손글씨 붓 (Nanum Brush)', value: "'Nanum Brush Script', cursive" },
  { label: '개구쟁이 (Gaegu)', value: "'Gaegu', cursive" },
  { label: '감자꽃 (Gamja Flower)', value: "'Gamja Flower', cursive" },
  { label: '하이멜로디 (Hi Melody)', value: "'Hi Melody', cursive" },
  { label: '서툰이야기 (Poor Story)', value: "'Poor Story', cursive" },
  { label: '싱글데이 (Single Day)', value: "'Single Day', cursive" },
  { label: '연성체 (Yeon Sung)', value: "'Yeon Sung', cursive" },
  { label: '동글체 (Dongle)', value: "'Dongle', sans-serif" },
  { label: '베이글팻 (Bagel Fat One)', value: "'Bagel Fat One', cursive" }
];

const DYNAMIC_FONT_URLS = {
  'IBM Plex Sans KR': 'IBM+Plex+Sans+KR:wght@400;500;600;700',
  'Nanum Gothic': 'Nanum+Gothic:wght@400;700',
  'Nanum Myeongjo': 'Nanum+Myeongjo:wght@400;700',
  'Gowun Dodum': 'Gowun+Dodum',
  'Gowun Batang': 'Gowun+Batang:wght@400;700',
  'Hahmlet': 'Hahmlet:wght@400;600;700',
  'Song Myung': 'Song+Myung',
  'Gothic A1': 'Gothic+A1:wght@400;500;600;700',
  'Do Hyeon': 'Do+Hyeon',
  'Jua': 'Jua',
  'Black Han Sans': 'Black+Han+Sans',
  'Sunflower': 'Sunflower:wght@500;700',
  'Stylish': 'Stylish',
  'Gugi': 'Gugi',
  'Nanum Pen Script': 'Nanum+Pen+Script',
  'Nanum Brush Script': 'Nanum+Brush+Script',
  'Gaegu': 'Gaegu:wght@400;700',
  'Gamja Flower': 'Gamja+Flower',
  'Hi Melody': 'Hi+Melody',
  'Poor Story': 'Poor+Story',
  'Single Day': 'Single+Day',
  'Yeon Sung': 'Yeon+Sung',
  'Dongle': 'Dongle:wght@400;700',
  'Bagel Fat One': 'Bagel+Fat+One'
};

const loadedDynamicFonts = new Set();

function ensureFontLoaded(fontStack) {
  const s = String(fontStack || '');
  Object.keys(DYNAMIC_FONT_URLS).forEach((name) => {
    if (loadedDynamicFonts.has(name) || !s.includes(name)) return;
    loadedDynamicFonts.add(name);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.dataset.dynamicFont = name;
    link.href = `https://fonts.googleapis.com/css2?family=${DYNAMIC_FONT_URLS[name]}&display=swap`;
    document.head.appendChild(link);
  });
}

function populateFontSelects() {
  const optsHtml = FONT_OPTIONS.map(f => `<option value="${escapeHtml(f.value)}" style="font-family: ${escapeHtml(f.value)}">${escapeHtml(f.label)}</option>`).join('');
  els.sysFontSelect.innerHTML = optsHtml;
  els.scriptureFontSelect.innerHTML = optsHtml;
}

function applyDisplaySettings() {
  const ds = state.displaySettings;
  ensureFontLoaded(ds.sysFont);
  ensureFontLoaded(ds.scriptureFont);
  document.documentElement.style.fontSize = `${ds.sysSize || 16}px`;
  document.documentElement.style.setProperty('--sys-font', ds.sysFont || "'Inter', 'Noto Sans KR', sans-serif");
  document.documentElement.style.setProperty('--scripture-font', ds.scriptureFont || "'Noto Serif KR', Georgia, serif");
  document.documentElement.style.setProperty('--scripture-size', `${ds.scriptureSize || 20}px`);

  els.sysFontSizeSlider.value = ds.sysSize || 16;
  els.sysFontSizeValue.textContent = `${ds.sysSize || 16}px`;
  els.sysFontSelect.value = ds.sysFont || "'Inter', 'Noto Sans KR', sans-serif";

  els.scriptureFontSizeSlider.value = ds.scriptureSize || 20;
  els.scriptureFontSizeValue.textContent = `${ds.scriptureSize || 20}px`;
  els.scriptureFontSelect.value = ds.scriptureFont || "'Noto Serif KR', Georgia, serif";

  safeSetStorage(STORAGE_KEYS.DISPLAY_SETTINGS, ds);
}

function applyTheme() {
  if (state.darkMode) {
    document.documentElement.classList.add('dark');
    els.themeLabel.textContent = '다크모드 ON';
  } else {
    document.documentElement.classList.remove('dark');
    els.themeLabel.textContent = '라이트모드 ON';
  }
  safeSetStorage(STORAGE_KEYS.THEME, state.darkMode);
}

function renderSelectors() {
  const cats = getCategories();
  if (!cats.includes(state.selectedCategory)) {
    state.selectedCategory = cats[0];
  }

  els.categorySelect.innerHTML = cats
    .map(cat => `<option value="${escapeHtml(cat)}" ${cat === state.selectedCategory ? 'selected' : ''}>${escapeHtml(cat)}</option>`)
    .join('');

  if (state.selectedCategory === CATEGORY_CHAPTER) {
    els.fullBibleSelectors.classList.remove('hidden');
    els.customChapterSelectorWrap.classList.add('hidden');

    const otOptions = BIBLE_BOOKS.map((b, i) => b.t === 'OT' ? `<option value="${i}" ${i === state.selectedBookIdx ? 'selected' : ''}>${b.ko} (${b.ch}장)</option>` : '').join('');
    const ntOptions = BIBLE_BOOKS.map((b, i) => b.t === 'NT' ? `<option value="${i}" ${i === state.selectedBookIdx ? 'selected' : ''}>${b.ko} (${b.ch}장)</option>` : '').join('');
    els.bookSelect.innerHTML = `<optgroup label="구약 성경 (39권)">${otOptions}</optgroup><optgroup label="신약 성경 (27권)">${ntOptions}</optgroup>`;

    const currentBook = BIBLE_BOOKS[state.selectedBookIdx];
    if (state.selectedFullChapterNum > currentBook.ch) {
      state.selectedFullChapterNum = 1;
    }
    const unit = currentBook.ko === '시편' ? '편' : '장';
    let chOpts = '';
    for (let c = 1; c <= currentBook.ch; c++) {
      chOpts += `<option value="${c}" ${c === state.selectedFullChapterNum ? 'selected' : ''}>${c}${unit}</option>`;
    }
    els.fullChapterSelect.innerHTML = chOpts;
  } else {
    els.fullBibleSelectors.classList.add('hidden');
    els.customChapterSelectorWrap.classList.remove('hidden');

    const filtered = [...BUILTIN_MEMORIZE_LISTS, ...state.customChapters].filter(ch => ch.category === state.selectedCategory);
    if (filtered.length === 0) {
      els.chapterSelect.innerHTML = `<option value="">등록된 목록 없음</option>`;
    } else {
      if (!filtered.some(ch => ch.id === state.selectedChapterId)) {
        state.selectedChapterId = filtered[0].id;
        state.verseIndex = 0;
      }
      els.chapterSelect.innerHTML = filtered
        .map(ch => `<option value="${escapeHtml(ch.id)}" ${ch.id === state.selectedChapterId ? 'selected' : ''}>${escapeHtml(ch.title)} (${ch.verses.length}구절)</option>`)
        .join('');
    }
  }
}

function renderModeTabs() {
  els.modeTabs.forEach(btn => {
    const active = btn.dataset.mode === state.mode;
    if (active) {
      btn.className = 'mode-tab px-2.5 sm:px-3 py-2 text-xs font-bold transition flex items-center justify-center gap-1 whitespace-nowrap bg-stone-900 dark:bg-amber-500 text-amber-50 dark:text-stone-950 border border-stone-900 dark:border-amber-400 shadow-[2px_2px_0_0_rgba(180,83,9,0.45)]';
    } else {
      btn.className = 'mode-tab px-2.5 sm:px-3 py-2 text-xs font-medium transition flex items-center justify-center gap-1 whitespace-nowrap bg-white/80 dark:bg-stone-900/70 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-700/80 hover:bg-white dark:hover:bg-stone-800 hover:border-stone-400 dark:hover:border-stone-500';
    }
  });

  if (state.mode === 'blank') {
    els.blankSettingsBar.classList.remove('hidden');
  } else {
    els.blankSettingsBar.classList.add('hidden');
  }
  updateMachineTabBadge();
  updateMissionTabBadge();
  if (els.chapterProgressSummary) {
    els.chapterProgressSummary.classList.toggle('hidden', !['copy', 'blank', 'recite'].includes(state.mode));
  }
  els.blankPercentSlider.value = state.blankPercent;
  els.blankPercentInput.value = state.blankPercent;
  updateBlankRefOnlyUI();
}

function updateBlankRefOnlyUI() {
  const active = Boolean(state.blankRefOnly);
  if (els.blankRefOnlyBtn) {
    if (active) {
      els.blankRefOnlyBtn.className = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold bg-amber-700 dark:bg-amber-600 border border-amber-700 dark:border-amber-600 text-white shadow-sm transition';
    } else {
      els.blankRefOnlyBtn.className = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-white dark:bg-stone-800 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition';
    }
  }
  if (els.blankPercentSlider) els.blankPercentSlider.classList.toggle('opacity-40', active);
  if (els.blankPercentInput) els.blankPercentInput.classList.toggle('opacity-40', active);
  if (els.reshuffleBlanksBtn) {
    els.reshuffleBlanksBtn.classList.toggle('opacity-40', active);
    els.reshuffleBlanksBtn.disabled = active;
  }
}

function resetStudySession() {
  state.awaitingNextAfterPass = false;
  stopVoiceRecognition();
  state.sessionActive = false;
  state.sessionCompleted = false;
  state.sessionQueue = [];
  state.sessionPos = 0;
  state.sessionPassedSet = new Set();
  state.sessionVerseResults = {};
  state.sessionStartTime = null;
  state.currentSessionLogId = null;
}

function startStudySession() {
  const ch = getCurrentChapter();
  if (!ch.isLoaded || ch.verses.length === 0) return;

  const indices = Array.from({ length: ch.verses.length }, (_, i) => i);
  if (state.orderType === 'random') {
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
  }
  state.sessionQueue = indices;
  state.sessionPos = 0;
  state.verseIndex = indices[0];
  state.sessionPassedSet = new Set();
  state.sessionVerseResults = {};
  state.sessionStartTime = Date.now();
  state.currentSessionLogId = null;
  state.sessionActive = true;
  state.sessionCompleted = false;
  if (state.mode === 'blank') generateBlankIndices();
  renderAll();
}

function updateSessionOrderUI() {
  const activeCls = 'px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1 bg-white dark:bg-stone-900 text-amber-800 dark:text-amber-300 shadow-sm';
  const idleCls = 'px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1 text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200';
  els.orderSeqBtn.className = state.orderType === 'sequential' ? activeCls : idleCls;
  els.orderRandBtn.className = state.orderType === 'random' ? activeCls : idleCls;
}

function renderVersePills() {
  updateSessionOrderUI();
  const ch = getCurrentChapter();
  if (!ch.isLoaded) {
    els.progressCountText.textContent = ch.isEmptyCustom ? '0 / 0구절' : '본문 미연결';
    return;
  }

  if (state.mode === 'exam') {
    els.progressCountText.textContent = `총 ${ch.verses.length}${ch.requiresRef ? '구절' : '절'}`;
    return;
  }
  const unitLabel = ch.requiresRef ? '구절' : '절';
  if (state.sessionActive) {
    els.progressCountText.textContent = `${state.sessionPassedSet.size} / ${ch.verses.length}${unitLabel}`;
  } else {
    const passed = getPassedSet(ch.id, state.mode);
    els.progressCountText.textContent = `${passed.length} / ${ch.verses.length}${unitLabel}`;
  }
}

function resetRefInputsStyle() {
  [els.refBookInput, els.refChapterInput, els.refVerseInput].forEach(inp => {
    inp.value = '';
    inp.classList.remove('border-red-500', 'bg-red-50', 'dark:bg-red-950/40', 'border-emerald-500', 'bg-emerald-50/70', 'dark:bg-emerald-950/40');
    inp.classList.add('border-stone-300', 'dark:border-stone-700');
  });
}

function hideAllMainSections() {
  els.emptyCustomNotice.classList.add('hidden');
  els.bibleDataNotice.classList.add('hidden');
  els.practiceCard.classList.add('hidden');
  els.sessionIdleCard.classList.add('hidden');
  els.sessionCompleteCard.classList.add('hidden');
  els.verseNavRow.classList.add('hidden');
  els.wrongNoteSection.classList.add('hidden');
  els.studyLogSection.classList.add('hidden');
  els.examSection.classList.add('hidden');
  els.examLogSection.classList.add('hidden');
  els.machineSection.classList.add('hidden');
  els.rankingSection.classList.add('hidden');
  els.missionSection.classList.add('hidden');
}

function renderPracticeArea() {
  if (state.mode !== 'exam') {
    stopExamTimer();
  }

  if (state.mode === 'wrongnote') {
    hideAllMainSections();
    els.wrongNoteSection.classList.remove('hidden');
    renderWrongNotesView();
    return;
  }

  if (state.mode === 'studylog') {
    hideAllMainSections();
    els.studyLogSection.classList.remove('hidden');
    renderStudyLogsView();
    return;
  }

  if (state.mode === 'examlog') {
    hideAllMainSections();
    els.examLogSection.classList.remove('hidden');
    renderExamLogsView();
    return;
  }

  if (state.mode === 'machine') {
    hideAllMainSections();
    els.machineSection.classList.remove('hidden');
    renderMachineView();
    return;
  }

  if (state.mode === 'ranking') {
    hideAllMainSections();
    els.rankingSection.classList.remove('hidden');
    renderRankingView();
    fetchCloudLeaderboard(true);
    return;
  }

  if (state.mode === 'mission') {
    hideAllMainSections();
    els.missionSection.classList.remove('hidden');
    renderMissionView();
    return;
  }

  hideAllMainSections();
  const ch = getCurrentChapter();
  if (ch.isEmptyCustom) {
    els.verseNavRow.classList.add('hidden');
    els.emptyCustomNotice.classList.remove('hidden');
    els.bibleDataNotice.classList.add('hidden');
    els.practiceCard.classList.add('hidden');
    const isReserved = RESERVED_BUILTIN_CATEGORIES.includes(state.selectedCategory);
    els.emptyCustomTitle.textContent = isReserved
      ? `'${state.selectedCategory}'은(는) 내장 전용 분류입니다`
      : `'${state.selectedCategory}'에 등록된 암송 목록이 없습니다`;
    els.emptyAddCustomBtn.classList.toggle('hidden', isReserved);
    return;
  }

  if (!ch.isLoaded) {
    els.verseNavRow.classList.add('hidden');
    els.emptyCustomNotice.classList.add('hidden');
    els.bibleDataNotice.classList.remove('hidden');
    els.practiceCard.classList.add('hidden');
    els.bibleNoticeTitle.textContent = `${ch.title} — 전체 성경 본문 데이터 연결이 필요합니다`;
    return;
  }

  if (state.mode === 'exam') {
    els.examSection.classList.remove('hidden');
    renderExamView(ch);
    return;
  }

  const modeNames = { copy: '1. 따라쓰기', blank: '2. 빈칸 채우기', recite: '3. 암송하기' };
  const unitWord = ch.requiresRef ? '구절' : '절';

  if (state.sessionCompleted) {
    els.sessionCompleteCard.classList.remove('hidden');
    return;
  }

  els.verseNavRow.classList.remove('hidden');
  updateSessionOrderUI();

  if (!state.sessionActive) {
    els.sessionOrderControls.classList.remove('hidden');
    els.sessionActiveStatus.classList.add('hidden');
    els.restartActiveSessionBtn.classList.add('hidden');
    els.stopActiveSessionBtn.classList.add('hidden');
    els.sessionIdleCard.classList.remove('hidden');
    els.sessionIdleTitle.textContent = `${ch.title} · ${modeNames[state.mode] || ''}`;
    const blankNote = state.mode === 'blank'
      ? (state.blankRefOnly ? ' · <strong>장절만 빈칸</strong>' : ` 및 빈칸 비율(${state.blankPercent}%)`)
      : '';
    els.sessionIdleDesc.innerHTML = `위에서 <strong>순서대로</strong> 또는 <strong>랜덤</strong>${blankNote}을 선택한 뒤 아래 <strong>시작하기</strong> 버튼을 눌러 한 바퀴(${ch.verses.length}${unitWord})를 시작하세요.`;
    return;
  }

  els.sessionOrderControls.classList.add('hidden');
  els.sessionActiveStatus.classList.remove('hidden');
  els.restartActiveSessionBtn.classList.remove('hidden');
  els.stopActiveSessionBtn.classList.remove('hidden');
  const orderLabel = state.orderType === 'random' ? '랜덤' : '순서대로';
  els.sessionStatusBadge.textContent = `${orderLabel} · ${state.sessionPos + 1} / ${state.sessionQueue.length}${unitWord}`;

  els.practiceCard.classList.remove('hidden');

  if (state.verseIndex >= ch.verses.length) state.verseIndex = 0;
  const vObj = getCurrentVerseObj();
  const verse = vObj.text;
  const isPassed = state.sessionPassedSet.has(state.verseIndex);
  const isRefBlankMode = state.mode === 'blank' && Boolean(state.blankRefOnly);

  els.currentChapterBadge.textContent = ch.title;
  els.currentVerseHeading.textContent = isRefBlankMode
    ? `장절 빈칸 (${state.sessionPos + 1} / ${state.sessionQueue.length})`
    : formatVerseHeading(ch, vObj, state.verseIndex);
  els.versePassedBadge.classList.toggle('hidden', !isPassed);

  els.prevVerseBtn.disabled = state.sessionPos <= 0;
  els.nextVerseBtn.disabled = state.sessionPos >= state.sessionQueue.length - 1;

  state.awaitingNextAfterPass = false;
  els.feedbackArea.classList.add('hidden');
  els.feedbackArea.innerHTML = '';
  state.hintShown = false;
  els.reciteHintBox.classList.add('hidden');

  // Show (성경, 장, 절) inputs ONLY in '장절만 빈칸' mode
  if (isRefBlankMode) {
    els.refInputArea.classList.remove('hidden');
    resetRefInputsStyle();
  } else {
    els.refInputArea.classList.add('hidden');
  }

  if (state.mode === 'copy') {
    els.copyDisplayArea.classList.remove('hidden');
    els.blankDisplayArea.classList.add('hidden');
    els.reciteDisplayArea.classList.add('hidden');
    els.fullInputArea.classList.remove('hidden');
    els.copyRefDisplay.classList.add('hidden');

    els.copyTargetText.textContent = verse;
    els.verseInput.value = '';
    els.verseInput.focus();
  } else if (state.mode === 'blank') {
    els.copyDisplayArea.classList.add('hidden');
    els.blankDisplayArea.classList.remove('hidden');
    els.reciteDisplayArea.classList.add('hidden');
    els.fullInputArea.classList.add('hidden');
    renderBlankTokens(verse, isRefBlankMode);
  } else {
    els.copyDisplayArea.classList.add('hidden');
    els.blankDisplayArea.classList.add('hidden');
    els.reciteDisplayArea.classList.remove('hidden');
    els.fullInputArea.classList.remove('hidden');
    els.verseInput.value = '';
    els.verseInput.focus();
  }
}

function renderBlankTokens(verse, isRefBlankMode) {
  if (isRefBlankMode) {
    els.blankTokensContainer.innerHTML = `<p class="font-scripture text-lg sm:text-2xl leading-relaxed text-stone-900 dark:text-stone-100">${escapeHtml(verse)}</p>`;
    if (els.blankHelpText) {
      els.blankHelpText.textContent = '위 말씀을 보고 아래에 알맞은 성경 · 장 · 절을 입력하세요. (Enter를 누르면 다음 칸 또는 제출로 이동합니다)';
    }
    els.refBookInput.focus();
    return;
  }

  if (els.blankHelpText) {
    els.blankHelpText.textContent = '빈칸에 알맞은 어절을 입력하세요. (한 칸 입력 후 Enter를 누르면 다음 칸 또는 제출로 이동합니다)';
  }

  const words = verse.trim().split(/\s+/);
  els.blankTokensContainer.innerHTML = words.map((word, idx) => {
    if (state.blankIndices.includes(idx)) {
      const widthCh = Math.max(4, word.length + 2);
      return `<input type="text" data-blank-idx="${idx}" data-target-word="${escapeHtml(word)}"
        style="width: ${widthCh}em"
        autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
        placeholder="빈칸"
        class="blank-input inline-block px-2 py-0.5 rounded-lg border-2 border-amber-400/80 dark:border-amber-600/80 bg-white dark:bg-stone-900 text-center font-scripture text-base sm:text-xl text-stone-900 dark:text-stone-100 placeholder:text-xs placeholder:font-sans placeholder:text-stone-300 dark:placeholder:text-stone-600 focus:border-amber-700 dark:focus:border-amber-400" />`;
    }
    return `<span>${escapeHtml(word)}</span>`;
  }).join('');

  const blankInputs = els.blankTokensContainer.querySelectorAll('.blank-input');
  if (blankInputs.length > 0) {
    blankInputs[0].focus();
  }
  blankInputs.forEach((inp, i) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.repeat && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        e.stopPropagation();
        if (i < blankInputs.length - 1) {
          blankInputs[i + 1].focus();
        } else {
          handleSubmit();
        }
      }
    });
  });
}

function updateWrongNoteBadge() {
  const cnt = state.wrongNotes.length;
  if (cnt > 0) {
    els.wrongNoteBadge.textContent = cnt > 99 ? '99+' : String(cnt);
    els.wrongNoteBadge.classList.remove('hidden');
  } else {
    els.wrongNoteBadge.classList.add('hidden');
  }
}

function isAdminUser() {
  return Boolean(state.currentUserId && state.currentUser === ADMIN_USERNAME);
}

function updateHeaderAuthUI() {
  if (state.currentUser) {
    const lv = getMachineLevelInfo(state.machine?.totalXp || 0).level;
    els.headerAuthLabel.textContent = `${state.currentUser} · Lv.${lv}`;
  } else {
    els.headerAuthLabel.textContent = '로그인 / 가입';
  }
  const adminBtn = document.getElementById('openAdminModalBtn');
  if (adminBtn) {
    if (isAdminUser()) {
      adminBtn.classList.remove('hidden');
      adminBtn.classList.add('inline-flex');
    } else {
      adminBtn.classList.add('hidden');
      adminBtn.classList.remove('inline-flex');
    }
  }
}

function getFavoritesList() {
  if (!state.stats || typeof state.stats !== 'object') {
    state.stats = { totalSubmitted: 0, monthlySubmitted: {}, favorites: [] };
  }
  if (!Array.isArray(state.stats.favorites)) {
    state.stats.favorites = [];
  }
  return state.stats.favorites;
}

function getCurrentFavoriteDescriptor() {
  const ch = getCurrentChapter();
  if (!ch || !ch.id) return null;
  if (state.selectedCategory === CATEGORY_CHAPTER) {
    return {
      key: `full::${state.selectedBookIdx}::${state.selectedFullChapterNum}`,
      category: CATEGORY_CHAPTER,
      title: ch.title,
      bookIdx: state.selectedBookIdx,
      fullChapterNum: state.selectedFullChapterNum,
      chapterId: ''
    };
  }
  return {
    key: `list::${state.selectedCategory}::${ch.id}`,
    category: state.selectedCategory,
    title: ch.title,
    bookIdx: null,
    fullChapterNum: null,
    chapterId: ch.id
  };
}

function renderFavoritesUI() {
  const favBtn = document.getElementById('toggleFavoriteBtn');
  const starIcon = document.getElementById('favoriteStarIcon');
  const quickBar = document.getElementById('favoritesQuickBar');
  const chipList = document.getElementById('favoritesChipList');
  if (!favBtn || !starIcon || !quickBar || !chipList) return;

  const favs = getFavoritesList();
  const cur = getCurrentFavoriteDescriptor();
  const isFav = Boolean(cur && favs.some(f => f.key === cur.key));

  starIcon.textContent = isFav ? '★' : '☆';
  if (isFav) {
    favBtn.className = 'inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-xl text-sm font-semibold border border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 transition shrink-0';
  } else {
    favBtn.className = 'inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-xl text-sm font-semibold border border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 hover:border-amber-400 transition shrink-0';
  }

  if (favs.length === 0) {
    quickBar.classList.add('hidden');
    quickBar.classList.remove('flex');
    chipList.innerHTML = '';
    return;
  }

  quickBar.classList.remove('hidden');
  quickBar.classList.add('flex');
  chipList.innerHTML = favs.map(f => {
    const active = Boolean(cur && cur.key === f.key);
    const cls = active
      ? 'bg-amber-700 text-white border-amber-700 dark:bg-amber-600 dark:border-amber-600'
      : 'bg-stone-50 dark:bg-stone-800/80 text-stone-700 dark:text-stone-200 border-stone-300 dark:border-stone-700 hover:border-amber-500';
    return `
      <div class="inline-flex items-center border ${cls} text-xs">
        <button type="button" data-fav-jump="${escapeHtml(f.key)}" class="px-2.5 py-1 font-medium transition truncate max-w-[180px]" title="${escapeHtml(f.category)} · ${escapeHtml(f.title)}">
          ${escapeHtml(f.title)}
        </button>
        <button type="button" data-fav-remove="${escapeHtml(f.key)}" title="즐겨찾기 해제"
          class="px-1.5 py-1 opacity-70 hover:opacity-100 border-l ${active ? 'border-amber-500/60' : 'border-stone-300 dark:border-stone-700'}">
          ×
        </button>
      </div>
    `;
  }).join('');
}

function toggleCurrentFavorite() {
  const cur = getCurrentFavoriteDescriptor();
  if (!cur) return;
  const favs = getFavoritesList();
  const idx = favs.findIndex(f => f.key === cur.key);
  if (idx >= 0) {
    favs.splice(idx, 1);
    persistActiveUserData();
    renderFavoritesUI();
    showToast(`'${cur.title}' 즐겨찾기를 해제했습니다.`);
  } else {
    favs.unshift(cur);
    persistActiveUserData();
    renderFavoritesUI();
    showToast(`'${cur.title}'을(를) 즐겨찾기에 추가했습니다.`);
  }
}

function jumpToFavorite(favKey) {
  const favs = getFavoritesList();
  const targetIdx = favs.findIndex(f => f.key === favKey);
  if (targetIdx < 0) return;
  const target = favs[targetIdx];

  stopVoiceRecognition();
  if (target.category === CATEGORY_CHAPTER) {
    state.selectedCategory = CATEGORY_CHAPTER;
    state.selectedBookIdx = Number(target.bookIdx) || 0;
    state.selectedFullChapterNum = Number(target.fullChapterNum) || 1;
  } else {
    const exists = [...BUILTIN_MEMORIZE_LISTS, ...state.customChapters].some(c => c.id === target.chapterId);
    if (!exists) {
      favs.splice(targetIdx, 1);
      persistActiveUserData();
      renderFavoritesUI();
      showToast('삭제된 목록이어서 즐겨찾기에서 정리했습니다.');
      return;
    }
    state.selectedCategory = target.category;
    state.selectedChapterId = target.chapterId;
  }
  state.verseIndex = 0;
  resetStudySession();
  if (state.mode === 'wrongnote' || state.mode === 'studylog' || state.mode === 'examlog' || state.mode === 'machine' || state.mode === 'ranking' || state.mode === 'mission') {
    state.mode = 'copy';
  }
  if (state.mode === 'blank') {
    generateBlankIndices();
  }
  renderAll();
  if (state.mode === 'exam') {
    const ch = getCurrentChapter();
    if (ch.isLoaded) renderExamView(ch, true);
  }
  showToast(`'${target.title}'(으)로 이동했습니다.`);
}

function renderAll() {
  updateHeaderAuthUI();
  renderFavoritesUI();
  updateWrongNoteBadge();
  renderSelectors();
  renderModeTabs();
  renderVersePills();
  renderPracticeArea();
  if (window.lucide) window.lucide.createIcons();
}

// =========================================================================
// 9. Submission & Grading Logic
// =========================================================================
function checkReferenceInputs(vObj) {
  const bookOk = matchBookName(els.refBookInput.value, vObj.book);
  const chapOk = !vObj.chapter || matchChapterNum(els.refChapterInput.value, vObj.chapter);
  const verseOk = !vObj.verseNum || matchVerseNum(els.refVerseInput.value, vObj.verseNum);

  const styleInput = (inp, ok) => {
    inp.classList.remove('border-stone-300', 'dark:border-stone-700', 'border-red-500', 'bg-red-50', 'dark:bg-red-950/40', 'border-emerald-500', 'bg-emerald-50/70', 'dark:bg-emerald-950/40');
    if (ok) {
      inp.classList.add('border-emerald-500', 'bg-emerald-50/70', 'dark:bg-emerald-950/40');
    } else {
      inp.classList.add('border-red-500', 'bg-red-50', 'dark:bg-red-950/40');
    }
  };

  styleInput(els.refBookInput, bookOk);
  styleInput(els.refChapterInput, chapOk);
  styleInput(els.refVerseInput, verseOk);

  return {
    allOk: bookOk && chapOk && verseOk,
    bookOk,
    chapOk,
    verseOk,
    expectedRef: formatRefDisplay(vObj)
  };
}

function handleSubmit() {
  if (state.awaitingNextAfterPass) {
    if (Date.now() - (state.lastPassedAt || 0) < 150) return;
    const nextBtn = document.getElementById('goNextAfterPassBtn');
    if (nextBtn) {
      nextBtn.click();
      return;
    }
  }
  stopVoiceRecognition();
  const ch = getCurrentChapter();
  if (!ch.isLoaded) return;
  const vObj = getCurrentVerseObj();
  const verse = vObj.text;
  const isRefBlankMode = state.mode === 'blank' && Boolean(state.blankRefOnly);
  const hasRef = isRefBlankMode;

  let refResult = { allOk: true };
  if (isRefBlankMode) {
    const hasAnyRefInput = Boolean(
      stripSpaces(els.refBookInput.value) ||
      stripSpaces(els.refChapterInput.value) ||
      stripSpaces(els.refVerseInput.value)
    );
    if (!hasAnyRefInput) {
      showToast('성경 · 장 · 절을 입력한 뒤 제출해주세요.');
      els.refBookInput.focus();
      return;
    }
    const targetRef = getEffectiveRefObj(ch, vObj, state.verseIndex);
    refResult = checkReferenceInputs(targetRef);
  }

  if (state.mode === 'blank') {
    if (isRefBlankMode) {
      recordSessionVerseAttempt(ch, vObj, state.verseIndex, refResult.allOk, '', !refResult.allOk);
      if (refResult.allOk) state.sessionPassedSet.add(state.verseIndex);
      saveOrUpdateCurrentSessionLog(ch, false);
      recordSubmissionStats();
      if (refResult.allOk) {
        onVerseSuccess(ch, refResult.expectedRef);
      } else {
        recordWrongNote(ch, vObj, 'blank', { blankErrors: [], refResult, hasRef: true });
        showBlankErrorFeedback([], refResult, true);
      }
      return;
    }
    const blankInputs = Array.from(els.blankTokensContainer.querySelectorAll('.blank-input'));
    if (blankInputs.length > 0 && blankInputs.every(inp => !stripSpaces(inp.value))) {
      showToast('빈칸에 말씀을 입력한 뒤 제출해주세요.');
      blankInputs[0].focus();
      return;
    }
    let allBlanksOk = true;
    let firstWrongBlank = null;
    const errorDetails = [];

    blankInputs.forEach((inp) => {
      const targetWord = inp.dataset.targetWord;
      const userVal = inp.value;
      const isMatch = normalizeRieulJiForGrade(userVal) === normalizeRieulJiForGrade(targetWord);

      if (isMatch) {
        inp.classList.remove('border-red-500', 'bg-red-50', 'dark:bg-red-950/40', 'border-amber-400/80');
        inp.classList.add('border-emerald-500', 'bg-emerald-50/70', 'dark:bg-emerald-950/40');
      } else {
        allBlanksOk = false;
        if (!firstWrongBlank) firstWrongBlank = inp;
        inp.classList.remove('border-emerald-500', 'border-amber-400/80');
        inp.classList.add('border-red-500', 'bg-red-50', 'dark:bg-red-950/40');
        const diff = computeCharDiff(targetWord, userVal);
        errorDetails.push({
          targetHtml: renderTargetWithRedErrors(targetWord, diff.targetMatched),
          inputHtml: renderInputWithRedErrors(userVal, diff.inputMatched)
        });
      }
    });

    recordSessionVerseAttempt(ch, vObj, state.verseIndex, allBlanksOk && refResult.allOk, '', !refResult.allOk);
    if (refResult.allOk && allBlanksOk) state.sessionPassedSet.add(state.verseIndex);
    saveOrUpdateCurrentSessionLog(ch, false);
    recordSubmissionStats();
    if (refResult.allOk && allBlanksOk) {
      onVerseSuccess(ch);
    } else {
      recordWrongNote(ch, vObj, 'blank', { blankErrors: errorDetails, refResult, hasRef });
      showBlankErrorFeedback(errorDetails, refResult, hasRef);
      if (firstWrongBlank) {
        firstWrongBlank.focus();
        firstWrongBlank.select();
      }
    }
    return;
  }

  const userText = els.verseInput.value;
  if (!stripSpaces(userText)) {
    showToast('말씀을 입력한 뒤 제출해주세요.');
    els.verseInput.focus();
    return;
  }

  const diff = computeCharDiff(verse, userText);
  const isOk = refResult.allOk && diff.isExact;
  recordSessionVerseAttempt(ch, vObj, state.verseIndex, isOk, userText, !refResult.allOk);
  if (isOk) state.sessionPassedSet.add(state.verseIndex);
  saveOrUpdateCurrentSessionLog(ch, false);
  recordSubmissionStats();
  if (isOk) {
    onVerseSuccess(ch);
  } else {
    recordWrongNote(ch, vObj, state.mode, { userText, refResult, hasRef });
    showFullErrorFeedback(verse, userText, diff, refResult, hasRef);
  }
}

function recordSessionVerseAttempt(ch, vObj, vIdx, isCorrect, userText, hadRefError) {
  const label = formatVerseHeading(ch, vObj, vIdx);
  const prev = state.sessionVerseResults[vIdx];
  if (!prev) {
    state.sessionVerseResults[vIdx] = {
      verseIdx: vIdx,
      verseLabel: label,
      firstTryCorrect: isCorrect,
      attempts: 1,
      passed: isCorrect,
      hadRefError: Boolean(hadRefError),
      targetText: vObj.text,
      lastUserText: userText || ''
    };
  } else {
    prev.attempts += 1;
    if (isCorrect) prev.passed = true;
    if (hadRefError) prev.hadRefError = true;
    if (userText) prev.lastUserText = userText;
  }
}

function incrementCompletionCount(ch, mode) {
  const key = `${ch.category}::${ch.title}`;
  if (!state.completionCounts[key]) {
    state.completionCounts[key] = {
      category: ch.category,
      title: ch.title,
      copy: 0,
      blank: 0,
      recite: 0,
      exam: 0
    };
  }
  state.completionCounts[key][mode] = (state.completionCounts[key][mode] || 0) + 1;
  persistActiveUserData();
}

function saveOrUpdateCurrentSessionLog(ch, isCompleted) {
  const now = new Date();
  const dateStr = getLocalDateStr(now);
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const elapsedSeconds = state.sessionStartTime
    ? Math.max(1, Math.floor((Date.now() - state.sessionStartTime) / 1000))
    : 0;

  const attemptedResults = state.sessionQueue
    .filter(vIdx => Boolean(state.sessionVerseResults[vIdx]))
    .map(vIdx => ({ ...state.sessionVerseResults[vIdx] }));

  if (attemptedResults.length === 0) return null;

  const passedVersesCount = attemptedResults.filter(r => r.passed).length;
  const firstTryCorrectCount = attemptedResults.filter(r => r.firstTryCorrect).length;
  const totalAttempts = attemptedResults.reduce((sum, r) => sum + r.attempts, 0);

  const payload = {
    type: 'session',
    completed: Boolean(isCompleted),
    date: dateStr,
    time: timeStr,
    category: ch.category,
    chapterId: ch.id,
    title: ch.title,
    mode: state.mode,
    orderType: state.orderType,
    blankPercent: state.mode === 'blank' ? (state.blankRefOnly ? 'ref' : state.blankPercent) : null,
    totalVerses: ch.verses.length,
    passedVersesCount,
    firstTryCorrectCount,
    totalAttempts,
    elapsedSeconds,
    isCorrect: Boolean(isCompleted) && firstTryCorrectCount === ch.verses.length,
    verseResults: attemptedResults
  };

  const existingIdx = state.currentSessionLogId
    ? state.studyLogs.findIndex(l => l.id === state.currentSessionLogId)
    : -1;

  if (existingIdx >= 0) {
    state.studyLogs[existingIdx] = { id: state.currentSessionLogId, ...payload };
  } else {
    const id = 'sl-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    state.currentSessionLogId = id;
    state.studyLogs.unshift({ id, ...payload });
  }
  persistActiveUserData();
  return payload;
}

function completeStudySession(ch) {
  const saved = saveOrUpdateCurrentSessionLog(ch, true);
  const firstTryCorrectCount = saved ? saved.firstTryCorrectCount : ch.verses.length;
  const elapsedSeconds = saved ? saved.elapsedSeconds : 0;

  incrementCompletionCount(ch, state.mode);
  persistActiveUserData();

  state.sessionActive = false;
  state.sessionCompleted = true;

  const modeLabelMap = { copy: '1. 따라쓰기', blank: state.blankRefOnly ? '2. 빈칸 채우기 (장절만)' : `2. 빈칸 채우기 (${state.blankPercent}%)`, recite: '3. 암송하기' };
  const orderLabel = state.orderType === 'random' ? '랜덤' : '순서대로';
  const unitWord = ch.requiresRef ? '구절' : '절';

  els.sessionCompleteTitle.textContent = `🎉 ${ch.title} (${modeLabelMap[state.mode]}) 한 바퀴 완료!`;
  els.sessionCompleteSummary.textContent = `${orderLabel} · 총 ${ch.verses.length}${unitWord} · 첫 시도 정답 ${firstTryCorrectCount}/${ch.verses.length} · 소요 시간 ${formatElapsedKorean(elapsedSeconds)} · 공부 기록에 저장되었습니다.`;

  renderVersePills();
  renderPracticeArea();
  showToast(`${ch.title} 한 바퀴를 완료했습니다!`);
}

function onVerseSuccess(ch, matchedRefText = '') {
  markVersePassed(ch.id, state.mode, state.verseIndex);
  state.sessionPassedSet.add(state.verseIndex);

  const isRefBlankMode = state.mode === 'blank' && Boolean(state.blankRefOnly);
  const verseXp = state.mode === 'copy'
    ? 100
    : state.mode === 'blank'
      ? (isRefBlankMode ? 150 : 100 + Number(state.blankPercent || 10))
      : state.mode === 'recite'
        ? 200
        : 0;
  const vObjNow = getCurrentVerseObj();
  const vLabel = formatVerseHeading(ch, vObjNow, state.verseIndex);
  if (verseXp > 0) {
    awardMachineXp(verseXp, state.mode, `${ch.title} ${vLabel}`);
  }

  if (state.sessionActive && state.sessionPassedSet.size >= state.sessionQueue.length) {
    completeStudySession(ch);
    return;
  }

  renderVersePills();
  els.versePassedBadge.classList.remove('hidden');

  let nextPos = -1;
  for (let p = state.sessionPos + 1; p < state.sessionQueue.length; p++) {
    if (!state.sessionPassedSet.has(state.sessionQueue[p])) {
      nextPos = p;
      break;
    }
  }
  if (nextPos === -1) {
    for (let p = 0; p < state.sessionQueue.length; p++) {
      if (!state.sessionPassedSet.has(state.sessionQueue[p])) {
        nextPos = p;
        break;
      }
    }
  }

  let nextActionHtml = '';
  if (nextPos >= 0) {
    const upcomingIdx = state.sessionQueue[nextPos];
    const upcomingObj = normalizeVerseItem(ch.verses[upcomingIdx]);
    const nextLabel = isRefBlankMode ? '다음 문제' : formatVerseHeading(ch, upcomingObj, upcomingIdx);
    nextActionHtml = `
      <div class="mt-3 flex justify-end">
        <button type="button" id="goNextAfterPassBtn"
          class="inline-flex items-center gap-1 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-700 hover:bg-emerald-800 text-white transition">
          ${isRefBlankMode ? '다음 문제 계속하기 → (Enter)' : `다음 (${nextLabel}) 계속하기 → (Enter)`}
        </button>
      </div>
    `;
  }

  const successHeadline = isRefBlankMode
    ? `정확합니다! (${escapeHtml(matchedRefText)})`
    : '정확합니다! 한 글자도 틀리지 않았습니다.';
  const successSub = isRefBlankMode
    ? '성경 · 장 · 절을 정확하게 맞추셨습니다.'
    : '개역한글 기준 완벽하게 일치합니다 (띄어쓰기 무시).';

  els.feedbackArea.className = 'rounded-2xl p-4 sm:p-5 border bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70';
  els.feedbackArea.innerHTML = `
    <div class="flex items-start gap-3">
      <div class="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
        ✓
      </div>
      <div class="flex-1">
        <p class="font-bold text-emerald-900 dark:text-emerald-200 text-base">${successHeadline}</p>
        <p class="text-xs sm:text-sm text-emerald-700 dark:text-emerald-300 mt-0.5">${successSub}</p>
        ${nextActionHtml}
      </div>
    </div>
  `;
  els.feedbackArea.classList.remove('hidden');

  state.awaitingNextAfterPass = nextPos >= 0;
  state.lastPassedAt = Date.now();

  const goNextBtn = document.getElementById('goNextAfterPassBtn');
  if (goNextBtn && nextPos >= 0) {
    goNextBtn.addEventListener('click', () => {
      state.awaitingNextAfterPass = false;
      state.sessionPos = nextPos;
      state.verseIndex = state.sessionQueue[nextPos];
      if (state.mode === 'blank') generateBlankIndices();
      renderVersePills();
      renderPracticeArea();
    });
  }
}

function buildRefErrorBanner(refResult, hasRef) {
  if (!hasRef || refResult.allOk) return '';
  return `
    <div class="bg-white dark:bg-stone-900 rounded-xl p-3 border border-red-300 dark:border-red-800 text-xs sm:text-sm text-red-700 dark:text-red-300">
      <strong>성경 장절 오류:</strong> 정답은 <span class="font-bold underline">${escapeHtml(refResult.expectedRef)}</span> 입니다. (빨간색 입력칸을 확인하세요)
    </div>
  `;
}

function showFullErrorFeedback(verse, userText, diff, refResult, hasRef) {
  const refHtml = buildRefErrorBanner(refResult, hasRef);
  const textDiffHtml = diff.isExact ? '' : `
    <div class="space-y-2 text-sm">
      <div class="bg-white dark:bg-stone-900 rounded-xl p-3.5 border border-red-200/80 dark:border-red-900/50">
        <div class="text-[11px] font-semibold text-stone-400 dark:text-stone-500 mb-1">개역한글 정답 (틀리거나 빠진 글자가 빨간색으로 표시됩니다)</div>
        <p class="font-scripture text-base sm:text-lg leading-relaxed">${renderTargetWithRedErrors(verse, diff.targetMatched)}</p>
      </div>
      <div class="bg-white dark:bg-stone-900 rounded-xl p-3.5 border border-stone-200 dark:border-stone-800">
        <div class="text-[11px] font-semibold text-stone-400 dark:text-stone-500 mb-1">내가 입력한 내용 (잘못 입력된 글자 취소선)</div>
        <p class="font-scripture text-base sm:text-lg leading-relaxed">${renderInputWithRedErrors(userText, diff.inputMatched)}</p>
      </div>
    </div>
  `;

  els.feedbackArea.className = 'rounded-2xl p-4 sm:p-5 border bg-red-50/80 dark:bg-red-950/25 border-red-200 dark:border-red-900/60';
  els.feedbackArea.innerHTML = `
    <div class="space-y-3">
      <div class="flex items-center gap-2 text-red-700 dark:text-red-300 font-bold text-sm sm:text-base">
        <span>✕ 틀린 부분이 있습니다. 빨간색 표시를 확인해주세요.</span>
      </div>
      ${refHtml}
      ${textDiffHtml}
    </div>
  `;
  els.feedbackArea.classList.remove('hidden');
}

function showBlankErrorFeedback(errorDetails, refResult, hasRef) {
  const refHtml = buildRefErrorBanner(refResult, hasRef);
  const itemsHtml = errorDetails.map(d => `
    <div class="flex flex-wrap items-center gap-2 bg-white dark:bg-stone-900 rounded-lg px-3 py-2 border border-red-200/70 dark:border-red-900/40 font-scripture text-base">
      <span class="text-xs font-sans font-semibold text-stone-400">정답:</span>
      <span>${d.targetHtml}</span>
      <span class="text-stone-300 dark:text-stone-700">|</span>
      <span class="text-xs font-sans font-semibold text-stone-400">입력:</span>
      <span>${d.inputHtml}</span>
    </div>
  `).join('');

  els.feedbackArea.className = 'rounded-2xl p-4 sm:p-5 border bg-red-50/80 dark:bg-red-950/25 border-red-200 dark:border-red-900/60';
  els.feedbackArea.innerHTML = `
    <div class="space-y-2.5">
      <p class="text-red-700 dark:text-red-300 font-bold text-sm sm:text-base">
        ✕ 틀린 부분이 있습니다. 빨간색으로 표시된 곳을 확인하세요.
      </p>
      ${refHtml}
      ${itemsHtml ? `<div class="space-y-1.5">${itemsHtml}</div>` : ''}
    </div>
  `;
  els.feedbackArea.classList.remove('hidden');
}

// =========================================================================
// 9.5. Wrong Note (오답노트) Recording, Filtering & Deletion
// =========================================================================
function getLocalDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function recordWrongNote(ch, vObj, mode, extra) {
  const now = new Date();
  const dateStr = getLocalDateStr(now);
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  let bookName = vObj.book || '';
  let chapterVal = vObj.chapter || '';
  let verseLabel = vObj.verseNum ? `${vObj.verseNum}절` : `${state.verseIndex + 1}절`;

  if (ch.category === CATEGORY_CHAPTER) {
    const b = BIBLE_BOOKS[state.selectedBookIdx];
    bookName = b ? b.ko : '';
    chapterVal = String(state.selectedFullChapterNum);
    verseLabel = `${state.verseIndex + 1}절`;
  } else {
    const idx = findBookIdxByName(bookName);
    if (idx >= 0) bookName = BIBLE_BOOKS[idx].ko;
  }

  const refError = (extra.hasRef && extra.refResult && !extra.refResult.allOk)
    ? {
        expectedRef: extra.refResult.expectedRef,
        inputRef: [els.refBookInput.value.trim(), els.refChapterInput.value.trim(), els.refVerseInput.value.trim()].filter(Boolean).join(' ') || '(입력 없음)'
      }
    : null;

  const entry = {
    id: 'wn-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    date: dateStr,
    time: timeStr,
    category: ch.category,
    chapterId: ch.id || '',
    verseIndex: state.verseIndex,
    bookIdx: ch.category === CATEGORY_CHAPTER ? state.selectedBookIdx : null,
    fullChapterNum: ch.category === CATEGORY_CHAPTER ? state.selectedFullChapterNum : null,
    title: ch.title,
    book: bookName,
    chapter: chapterVal,
    verseLabel,
    mode, // 'copy' | 'blank' | 'recite'
    blankPercent: mode === 'blank' ? (state.blankRefOnly ? 'ref' : state.blankPercent) : null,
    targetText: vObj.text,
    userText: extra.userText || '',
    blankErrors: extra.blankErrors || [],
    refError
  };

  state.wrongNotes.unshift(entry);
  persistActiveUserData();
  updateWrongNoteBadge();
}

function resolveWrongNoteTarget(note) {
  if (!note) return { ok: false, reason: '오답 정보를 찾을 수 없습니다.' };

  if (note.category === CATEGORY_CHAPTER) {
    const bIdx = typeof note.bookIdx === 'number'
      ? note.bookIdx
      : findBookIdxByName(note.book);
    const chNum = typeof note.fullChapterNum === 'number'
      ? note.fullChapterNum
      : parseInt(String(note.chapter || '').replace(/[^\d]/g, ''), 10);

    if (bIdx < 0 || !Number.isFinite(chNum) || chNum <= 0) {
      return { ok: false, reason: '해당 성경 장 정보를 확인할 수 없습니다.' };
    }

    const verses = (state.fullBibleData && state.fullBibleData.books[bIdx] && state.fullBibleData.books[bIdx][chNum])
      ? state.fullBibleData.books[bIdx][chNum]
      : (BUILTIN_CHAPTERS.find(b => b.bookIdx === bIdx && b.chapterNum === chNum)?.verses || null);

    if (!verses || verses.length === 0) {
      return { ok: false, reason: '전체 성경 본문 데이터를 먼저 불러와 주세요.' };
    }

    let vIdx = typeof note.verseIndex === 'number'
      ? note.verseIndex
      : parseInt(String(note.verseLabel || '').replace(/[^\d]/g, ''), 10) - 1;
    if (!Number.isFinite(vIdx) || vIdx < 0 || vIdx >= verses.length) {
      const targetClean = stripSpaces(note.targetText || '');
      const matchedIdx = targetClean ? verses.findIndex(v => stripSpaces(normalizeVerseItem(v).text) === targetClean) : -1;
      vIdx = matchedIdx >= 0 ? matchedIdx : 0;
    }

    return {
      ok: true,
      category: CATEGORY_CHAPTER,
      bookIdx: bIdx,
      fullChapterNum: chNum,
      chapterId: '',
      verseIndex: vIdx,
      title: `${BIBLE_BOOKS[bIdx]?.ko || note.book} ${chNum}${BIBLE_BOOKS[bIdx]?.ko === '시편' ? '편' : '장'} ${vIdx + 1}절`
    };
  }

  const allLists = [...BUILTIN_MEMORIZE_LISTS, ...state.customChapters];
  let list = note.chapterId ? allLists.find(c => c.id === note.chapterId) : null;
  if (!list) {
    list = allLists.find(c => c.category === note.category && c.title === note.title)
      || allLists.find(c => c.title === note.title);
  }
  if (!list) {
    return { ok: false, reason: '삭제되었거나 찾을 수 없는 암송 목록입니다.' };
  }

  let vIdx = typeof note.verseIndex === 'number' ? note.verseIndex : -1;
  if (vIdx < 0 || vIdx >= list.verses.length) {
    const targetClean = stripSpaces(note.targetText || '');
    if (targetClean) {
      vIdx = list.verses.findIndex(v => stripSpaces(normalizeVerseItem(v).text) === targetClean);
    }
  }
  if (vIdx < 0 || vIdx >= list.verses.length) {
    const labelNum = parseInt(String(note.verseLabel || '').replace(/[^\d]/g, ''), 10);
    vIdx = Number.isFinite(labelNum) && labelNum > 0
      ? list.verses.findIndex(v => String(normalizeVerseItem(v).verseNum || '') === String(labelNum))
      : -1;
  }
  if (vIdx < 0 || vIdx >= list.verses.length) vIdx = 0;

  return {
    ok: true,
    category: list.category,
    bookIdx: null,
    fullChapterNum: null,
    chapterId: list.id,
    verseIndex: vIdx,
    title: `${list.title} (${vIdx + 1}번)`
  };
}

function jumpToWrongNotePractice(noteId, targetMode) {
  const note = state.wrongNotes.find(n => n.id === noteId);
  const resolved = resolveWrongNoteTarget(note);
  if (!resolved.ok) {
    showToast(resolved.reason);
    return;
  }

  stopVoiceRecognition();
  state.selectedCategory = resolved.category;
  if (resolved.category === CATEGORY_CHAPTER) {
    state.selectedBookIdx = resolved.bookIdx;
    state.selectedFullChapterNum = resolved.fullChapterNum;
  } else {
    state.selectedChapterId = resolved.chapterId;
  }
  state.mode = targetMode === 'recite' ? 'recite' : 'copy';
  state.orderType = 'sequential';
  state.awaitingNextAfterPass = false;

  startStudySession();
  const qPos = state.sessionQueue.indexOf(resolved.verseIndex);
  if (qPos >= 0) {
    state.sessionPos = qPos;
    state.verseIndex = resolved.verseIndex;
    renderAll();
  }
  if (els.practiceCard) {
    els.practiceCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const modeName = state.mode === 'recite' ? '암송하기' : '따라쓰기';
  showToast(`'${resolved.title}' ${modeName}(으)로 이동했습니다.`);
}

function getFilteredWrongNotes() {
  const cat = els.wnCategoryFilter.value;
  const book = els.wnBookFilter.value;
  const chap = els.wnChapterFilter.value;
  const mode = els.wnModeFilter.value;
  const date = els.wnDateFilter.value;

  return state.wrongNotes.filter(item => {
    if (cat !== 'ALL' && item.category !== cat) return false;
    if (book !== 'ALL' && item.book !== book) return false;
    if (chap !== 'ALL' && String(item.chapter) !== chap) return false;
    if (mode !== 'ALL' && item.mode !== mode) return false;
    if (date !== 'ALL' && item.date !== date) return false;
    return true;
  });
}

function populateWrongNoteFilters() {
  const prevCat = els.wnCategoryFilter.value;
  const prevBook = els.wnBookFilter.value;
  const prevChap = els.wnChapterFilter.value;
  const prevDate = els.wnDateFilter.value;

  const cats = Array.from(new Set([...DEFAULT_CATEGORIES, ...state.wrongNotes.map(n => n.category)]));
  els.wnCategoryFilter.innerHTML = `<option value="ALL">전체</option>` +
    cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  els.wnCategoryFilter.value = cats.includes(prevCat) ? prevCat : 'ALL';

  const books = Array.from(new Set(state.wrongNotes.map(n => n.book).filter(Boolean)));
  els.wnBookFilter.innerHTML = `<option value="ALL">전체</option>` +
    books.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
  els.wnBookFilter.value = books.includes(prevBook) ? prevBook : 'ALL';

  const selectedBook = els.wnBookFilter.value;
  const chapters = Array.from(new Set(
    state.wrongNotes
      .filter(n => selectedBook === 'ALL' || n.book === selectedBook)
      .map(n => String(n.chapter))
      .filter(Boolean)
  )).sort((a, b) => Number(a) - Number(b));
  els.wnChapterFilter.innerHTML = `<option value="ALL">전체</option>` +
    chapters.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}장/편</option>`).join('');
  els.wnChapterFilter.value = chapters.includes(prevChap) ? prevChap : 'ALL';

  const dates = Array.from(new Set(state.wrongNotes.map(n => n.date))).sort((a, b) => b.localeCompare(a));
  els.wnDateFilter.innerHTML = `<option value="ALL">전체</option>` +
    dates.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('');
  els.wnDateFilter.value = dates.includes(prevDate) ? prevDate : 'ALL';
}

function updateWrongNoteSelectionUI(filtered) {
  const visibleIds = filtered.map(n => n.id);
  const selectedCount = visibleIds.filter(id => state.selectedWrongNoteIds.has(id)).length;
  els.deleteSelectedWrongNotesBtn.disabled = selectedCount === 0;
  els.deleteSelectedWrongNotesText.textContent = selectedCount > 0 ? `선택 삭제 (${selectedCount})` : '선택 삭제';
  els.selectAllWrongNotesChk.checked = visibleIds.length > 0 && selectedCount === visibleIds.length;
}

function renderWrongNotesView() {
  populateWrongNoteFilters();
  const filtered = getFilteredWrongNotes();
  els.deleteFilteredWrongNotesBtn.disabled = filtered.length === 0;
  updateWrongNoteSelectionUI(filtered);

  if (filtered.length === 0) {
    els.wrongNoteList.innerHTML = `
      <div class="bg-white dark:bg-stone-900 rounded-2xl border border-dashed border-stone-300 dark:border-stone-700 p-10 text-center space-y-2">
        <p class="text-sm font-semibold text-stone-600 dark:text-stone-300">저장된 오답 기록이 없습니다.</p>
        <p class="text-xs text-stone-400 dark:text-stone-500">따라쓰기·빈칸 채우기·암송하기에서 틀린 구절을 제출하면 이곳에 자동으로 기록됩니다.</p>
      </div>
    `;
    return;
  }

  els.wrongNoteList.innerHTML = filtered.map(item => {
    const blankLabel = item.blankPercent === 'ref' ? '빈칸 채우기 (장절만)' : (item.blankPercent != null ? `빈칸 채우기 (${item.blankPercent}%)` : '빈칸 채우기');
    const modeBadge = item.mode === 'blank'
      ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">${blankLabel}</span>`
      : item.mode === 'copy'
        ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">따라쓰기</span>'
        : '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-purple-100 dark:bg-purple-900/40 text-purple-800 dark:text-purple-300">암송하기</span>';

    const unit = item.book === '시편' ? '편' : '장';
    const locStr = item.book
      ? `${item.book} ${item.chapter ? item.chapter + unit : ''} ${item.verseLabel}`.trim()
      : `${item.title} ${item.verseLabel}`;

    const refErrorHtml = item.refError
      ? `<div class="rounded-xl px-3 py-2 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
           <strong>성경 장절 오류:</strong> 정답 <span class="font-bold underline">${escapeHtml(item.refError.expectedRef)}</span> · 입력: ${escapeHtml(item.refError.inputRef)}
         </div>`
      : '';

    let bodyHtml = '';
    if (item.mode === 'recite' || item.mode === 'copy') {
      const diff = computeCharDiff(item.targetText, item.userText);
      bodyHtml = `
        <div class="space-y-2">
          <div class="rounded-xl p-3 bg-parchment-100/60 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-700/70">
            <div class="text-[11px] font-semibold text-stone-400 mb-1">개역한글 정답</div>
            <p class="font-scripture text-sm sm:text-base leading-relaxed">${renderTargetWithRedErrors(item.targetText, diff.targetMatched)}</p>
          </div>
          <div class="rounded-xl p-3 bg-stone-50 dark:bg-stone-800/30 border border-stone-200/60 dark:border-stone-800">
            <div class="text-[11px] font-semibold text-stone-400 mb-1">내 입력</div>
            <p class="font-scripture text-sm sm:text-base leading-relaxed">${renderInputWithRedErrors(item.userText, diff.inputMatched)}</p>
          </div>
        </div>
      `;
    } else {
      const pairsHtml = (item.blankErrors || []).map(d => `
        <div class="inline-flex flex-wrap items-center gap-1.5 bg-stone-50 dark:bg-stone-800/60 rounded-lg px-2.5 py-1.5 border border-red-200/70 dark:border-red-900/40 font-scripture text-sm">
          <span class="text-[11px] font-sans text-stone-400">정답:</span>
          <span>${d.targetHtml}</span>
          <span class="text-stone-300 dark:text-stone-700">|</span>
          <span class="text-[11px] font-sans text-stone-400">입력:</span>
          <span>${d.inputHtml}</span>
        </div>
      `).join(' ');
      bodyHtml = `
        <div class="space-y-2">
          <div class="rounded-xl p-3 bg-parchment-100/60 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-700/70">
            <div class="text-[11px] font-semibold text-stone-400 mb-1">개역한글 본문</div>
            <p class="font-scripture text-sm sm:text-base leading-relaxed text-stone-800 dark:text-stone-200">${escapeHtml(item.targetText)}</p>
          </div>
          ${pairsHtml ? `<div class="flex flex-wrap gap-1.5">${pairsHtml}</div>` : ''}
        </div>
      `;
    }

    const checked = state.selectedWrongNoteIds.has(item.id) ? 'checked' : '';

    return `
      <article class="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/90 dark:border-stone-800 p-4 sm:p-5 shadow-sm flex items-start gap-3">
        <input type="checkbox" data-select-wn="${escapeHtml(item.id)}" ${checked}
          class="mt-1 rounded accent-amber-700 cursor-pointer shrink-0" />
        <div class="flex-1 min-w-0 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              ${modeBadge}
              <span class="text-xs font-semibold text-stone-500 dark:text-stone-400">${escapeHtml(item.category)}</span>
              <span class="font-bold text-sm text-stone-900 dark:text-stone-100">${escapeHtml(locStr)}</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
              <span class="text-xs text-stone-400 dark:text-stone-500 mr-1">${escapeHtml(item.date)} ${escapeHtml(item.time)}</span>
              <button type="button" data-jump-wn="${escapeHtml(item.id)}" data-jump-mode="copy"
                class="px-2 py-1 text-[11px] font-semibold border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-700 hover:text-white transition">
                따라쓰기
              </button>
              <button type="button" data-jump-wn="${escapeHtml(item.id)}" data-jump-mode="recite"
                class="px-2 py-1 text-[11px] font-semibold border border-purple-300 dark:border-purple-700 text-purple-800 dark:text-purple-300 hover:bg-purple-700 hover:text-white transition">
                암송하기
              </button>
              <button type="button" data-del-wn="${escapeHtml(item.id)}"
                class="px-2 py-1 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition">
                삭제
              </button>
            </div>
          </div>
          ${refErrorHtml}
          ${bodyHtml}
        </div>
      </article>
    `;
  }).join('');

  els.wrongNoteList.querySelectorAll('[data-select-wn]').forEach(chk => {
    chk.addEventListener('change', () => {
      const id = chk.dataset.selectWn;
      if (chk.checked) state.selectedWrongNoteIds.add(id);
      else state.selectedWrongNoteIds.delete(id);
      updateWrongNoteSelectionUI(filtered);
    });
  });

  els.wrongNoteList.querySelectorAll('[data-jump-wn]').forEach(btn => {
    btn.addEventListener('click', () => {
      jumpToWrongNotePractice(btn.dataset.jumpWn, btn.dataset.jumpMode);
    });
  });

  els.wrongNoteList.querySelectorAll('[data-del-wn]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delWn;
      state.wrongNotes = state.wrongNotes.filter(n => n.id !== id);
      state.selectedWrongNoteIds.delete(id);
      persistActiveUserData();
      updateWrongNoteBadge();
      renderWrongNotesView();
      showToast('오답 기록이 삭제되었습니다.');
    });
  });
}


// =========================================================================
// 9.6. Study Log (공부 기록) Recording, Selection & Deletion
// =========================================================================
function recordSubmissionStats() {
  const dateStr = getLocalDateStr(new Date());
  const monthKey = dateStr.slice(0, 7);
  state.stats.totalSubmitted = (state.stats.totalSubmitted || 0) + 1;
  if (!state.stats.monthlySubmitted) state.stats.monthlySubmitted = {};
  state.stats.monthlySubmitted[monthKey] = (state.stats.monthlySubmitted[monthKey] || 0) + 1;
  if (!state.stats.studyDates) state.stats.studyDates = [];
  if (!state.stats.studyDates.includes(dateStr)) state.stats.studyDates.push(dateStr);
  recomputeStreaks();
  persistActiveUserData();
  updateHeaderAuthUI();
}

function recomputeStreaks() {
  const uniqueDates = Array.from(new Set([
    ...(state.stats.studyDates || []),
    ...state.studyLogs.map(l => l.date)
  ].filter(Boolean))).sort();
  if (uniqueDates.length === 0) {
    state.stats.currentStreak = 0;
    state.stats.maxStreak = 0;
    return;
  }

  const toDays = (str) => {
    const [y, m, d] = str.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  };

  const dayNums = uniqueDates.map(toDays);
  let maxStreak = 1;
  let run = 1;
  for (let i = 1; i < dayNums.length; i++) {
    if (dayNums[i] === dayNums[i - 1] + 1) {
      run++;
      if (run > maxStreak) maxStreak = run;
    } else {
      run = 1;
    }
  }

  const todayNum = toDays(getLocalDateStr(new Date()));
  const lastDay = dayNums[dayNums.length - 1];
  let currentStreak = 0;
  if (lastDay === todayNum || lastDay === todayNum - 1) {
    currentStreak = 1;
    for (let i = dayNums.length - 2; i >= 0; i--) {
      if (dayNums[i] === dayNums[i + 1] - 1) currentStreak++;
      else break;
    }
  }

  state.stats.currentStreak = currentStreak;
  state.stats.maxStreak = Math.max(state.stats.maxStreak || 0, maxStreak);
}

function getFilteredStudyLogs() {
  const cat = els.slCategoryFilter.value;
  const mode = els.slModeFilter.value;
  const res = els.slResultFilter.value;
  const date = els.slDateFilter.value;

  return state.studyLogs.filter(item => {
    if (cat !== 'ALL' && item.category !== cat) return false;
    if (mode !== 'ALL' && item.mode !== mode) return false;
    if (res === 'correct' && !item.isCorrect) return false;
    if (res === 'wrong' && item.isCorrect) return false;
    if (date !== 'ALL' && item.date !== date) return false;
    return true;
  });
}

function populateStudyLogFilters() {
  const prevCat = els.slCategoryFilter.value;
  const prevDate = els.slDateFilter.value;

  const cats = Array.from(new Set([...DEFAULT_CATEGORIES, ...state.studyLogs.map(l => l.category)]));
  els.slCategoryFilter.innerHTML = `<option value="ALL">전체</option>` +
    cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  els.slCategoryFilter.value = cats.includes(prevCat) ? prevCat : 'ALL';

  const dates = Array.from(new Set(state.studyLogs.map(l => l.date))).sort((a, b) => b.localeCompare(a));
  els.slDateFilter.innerHTML = `<option value="ALL">전체</option>` +
    dates.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('');
  els.slDateFilter.value = dates.includes(prevDate) ? prevDate : 'ALL';
}

function updateStudyLogSelectionUI(filtered) {
  const visibleIds = filtered.map(l => l.id);
  const selectedCount = visibleIds.filter(id => state.selectedStudyLogIds.has(id)).length;
  els.deleteSelectedStudyLogsBtn.disabled = selectedCount === 0;
  els.deleteSelectedStudyLogsText.textContent = selectedCount > 0 ? `선택 삭제 (${selectedCount})` : '선택 삭제';
  els.selectAllStudyLogsChk.checked = visibleIds.length > 0 && selectedCount === visibleIds.length;
}

function renderCompletionSummary() {
  const catFilter = els.slCategoryFilter.value;
  const rows = Object.values(state.completionCounts || {}).filter(r => {
    if (catFilter !== 'ALL' && r.category !== catFilter) return false;
    return (r.copy || 0) + (r.blank || 0) + (r.recite || 0) + (r.exam || 0) > 0;
  });

  if (rows.length === 0) {
    els.completionSummaryBody.innerHTML = `
      <p class="text-xs text-stone-400 dark:text-stone-500 py-3 text-center">아직 한 바퀴를 완료한 장이나 목록이 없습니다.</p>
    `;
    return;
  }

  rows.sort((a, b) => {
    const totB = (b.copy || 0) + (b.blank || 0) + (b.recite || 0) + (b.exam || 0);
    const totA = (a.copy || 0) + (a.blank || 0) + (a.recite || 0) + (a.exam || 0);
    return totB - totA;
  });

  els.completionSummaryBody.innerHTML = `
    <table class="w-full text-xs sm:text-sm text-left border-collapse">
      <thead>
        <tr class="border-b border-stone-200 dark:border-stone-800 text-[11px] font-semibold text-stone-500 dark:text-stone-400">
          <th class="py-2 pr-3">분류 / 장(목록)</th>
          <th class="py-2 px-2 text-center">따라쓰기</th>
          <th class="py-2 px-2 text-center">빈칸 채우기</th>
          <th class="py-2 px-2 text-center">암송하기</th>
          <th class="py-2 px-2 text-center">시험보기</th>
          <th class="py-2 pl-2 text-center">합계</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-stone-100 dark:divide-stone-800/70">
        ${rows.map(r => {
          const c1 = r.copy || 0;
          const c2 = r.blank || 0;
          const c3 = r.recite || 0;
          const c4 = r.exam || 0;
          const tot = c1 + c2 + c3 + c4;
          return `
            <tr class="hover:bg-stone-50/70 dark:hover:bg-stone-800/40">
              <td class="py-2 pr-3">
                <span class="text-[11px] text-stone-400 dark:text-stone-500 block">${escapeHtml(r.category)}</span>
                <span class="font-bold text-stone-900 dark:text-stone-100">${escapeHtml(r.title)}</span>
              </td>
              <td class="py-2 px-2 text-center font-semibold text-stone-700 dark:text-stone-300">${c1}회</td>
              <td class="py-2 px-2 text-center font-semibold text-amber-700 dark:text-amber-300">${c2}회</td>
              <td class="py-2 px-2 text-center font-semibold text-purple-700 dark:text-purple-300">${c3}회</td>
              <td class="py-2 px-2 text-center font-semibold text-emerald-700 dark:text-emerald-300">${c4}회</td>
              <td class="py-2 pl-2 text-center font-extrabold text-stone-900 dark:text-stone-50">${tot}회</td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;
}

function renderStudyLogsView() {
  populateStudyLogFilters();
  renderCompletionSummary();
  const filtered = getFilteredStudyLogs();
  updateStudyLogSelectionUI(filtered);

  if (filtered.length === 0) {
    els.studyLogList.innerHTML = `
      <div class="bg-white dark:bg-stone-900 rounded-2xl border border-dashed border-stone-300 dark:border-stone-700 p-10 text-center space-y-2">
        <p class="text-sm font-semibold text-stone-600 dark:text-stone-300">저장된 공부 기록이 없습니다.</p>
        <p class="text-xs text-stone-400 dark:text-stone-500">따라쓰기·빈칸 채우기·암송하기에서 '시작'을 눌러 한 바퀴를 완료하면 구절별 결과와 함께 저장됩니다.</p>
      </div>
    `;
    return;
  }

  const modeMap = {
    copy: '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">1. 따라쓰기</span>',
    blank: '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">2. 빈칸 채우기</span>',
    recite: '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-purple-100 dark:bg-purple-900/40 text-purple-800 dark:text-purple-300">3. 암송하기</span>'
  };

  els.studyLogList.innerHTML = filtered.map(item => {
    const checked = state.selectedStudyLogIds.has(item.id) ? 'checked' : '';

    if (item.type === 'session') {
      const orderBadge = item.orderType === 'random'
        ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300">랜덤</span>'
        : '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">순서대로</span>';

      const passedCount = item.passedVersesCount != null ? item.passedVersesCount : (item.verseResults || []).filter(r => r.passed !== false).length;
      const isCompleted = item.completed !== false;
      const statusBadge = !isCompleted
        ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-200">부분 진행 (${passedCount}/${item.totalVerses}절)</span>`
        : item.firstTryCorrectCount === item.totalVerses
          ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">완료 · 첫 시도 100%</span>'
          : `<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">완료 · 첫 시도 ${item.firstTryCorrectCount}/${item.totalVerses}</span>`;

      const sessionModeBadge = item.mode === 'blank' && item.blankPercent != null
        ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">2. 빈칸 채우기 (${item.blankPercent === 'ref' ? '장절만' : item.blankPercent + '%'})</span>`
        : (modeMap[item.mode] || '');

      const detailRows = (item.verseResults || []).map(r => {
        const st = r.passed === false
          ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300">미통과 (${r.attempts}회 시도)</span>`
          : r.firstTryCorrect
            ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">첫 시도 정답</span>'
            : `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">재시도 통과 (${r.attempts}회)</span>`;
        return `
          <div class="py-2 border-b border-stone-100 dark:border-stone-800 last:border-b-0 space-y-1">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="flex items-center gap-2">
                ${st}
                <span class="font-bold text-stone-800 dark:text-stone-200">${escapeHtml(r.verseLabel)}</span>
                ${r.hadRefError ? '<span class="text-[11px] text-red-500">(장절 오답 이력)</span>' : ''}
              </div>
            </div>
            <p class="font-scripture text-xs sm:text-sm text-stone-600 dark:text-stone-300 leading-relaxed">${escapeHtml(r.targetText)}</p>
          </div>
        `;
      }).join('');

      return `
        <article class="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/90 dark:border-stone-800 p-4 shadow-sm flex items-start gap-3">
          <input type="checkbox" data-select-sl="${escapeHtml(item.id)}" ${checked}
            class="mt-1 rounded accent-amber-700 cursor-pointer shrink-0" />
          <div class="flex-1 min-w-0 space-y-2">
            <div class="cursor-pointer space-y-1.5" data-toggle-sl-detail="${escapeHtml(item.id)}">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  ${statusBadge}
                  ${sessionModeBadge}
                  ${orderBadge}
                  <span class="text-xs font-semibold text-stone-500 dark:text-stone-400">${escapeHtml(item.category)}</span>
                  <span class="font-bold text-sm text-stone-900 dark:text-stone-100">${escapeHtml(item.title)}</span>
                </div>
                <div class="flex items-center gap-2.5 shrink-0">
                  <span class="text-xs text-stone-400 dark:text-stone-500">${escapeHtml(item.date)} ${escapeHtml(item.time)}</span>
                  <button type="button" data-del-sl="${escapeHtml(item.id)}"
                    class="px-2 py-1 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition">
                    삭제
                  </button>
                </div>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600 dark:text-stone-300">
                <div class="flex flex-wrap items-center gap-3">
                  <span>통과 구절: <strong>${passedCount} / ${item.totalVerses}절</strong></span>
                  <span>총 시도: <strong>${item.totalAttempts}회</strong></span>
                  <span>소요 시간: <strong>${formatElapsedKorean(item.elapsedSeconds || 0)}</strong></span>
                </div>
                <span class="text-[11px] font-semibold text-amber-700 dark:text-amber-400" data-toggle-sl-label="${escapeHtml(item.id)}">구절별 결과 보기 ▾</span>
              </div>
            </div>
            <div id="sl-detail-${escapeHtml(item.id)}" class="hidden rounded-xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200/70 dark:border-stone-700/70 px-3 py-2">
              ${detailRows}
            </div>
          </div>
        </article>
      `;
    }

    // Legacy single-verse study log item fallback
    const resultBadge = item.isCorrect
      ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">정답</span>'
      : '<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300">오답</span>';

    const unit = item.book === '시편' ? '편' : '장';
    const locStr = item.book
      ? `${item.book} ${item.chapter ? item.chapter + unit : ''} ${item.verseLabel}`.trim()
      : `${item.title} ${item.verseLabel}`;

    return `
      <article class="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/90 dark:border-stone-800 p-4 shadow-sm flex items-start gap-3">
        <input type="checkbox" data-select-sl="${escapeHtml(item.id)}" ${checked}
          class="mt-1 rounded accent-amber-700 cursor-pointer shrink-0" />
        <div class="flex-1 min-w-0 space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              ${resultBadge}
              ${modeMap[item.mode] || ''}
              <span class="text-xs font-semibold text-stone-500 dark:text-stone-400">${escapeHtml(item.category)}</span>
              <span class="font-bold text-sm text-stone-900 dark:text-stone-100">${escapeHtml(locStr)}</span>
            </div>
            <div class="flex items-center gap-2.5 shrink-0">
              <span class="text-xs text-stone-400 dark:text-stone-500">${escapeHtml(item.date)} ${escapeHtml(item.time)}</span>
              <button type="button" data-del-sl="${escapeHtml(item.id)}"
                class="px-2 py-1 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition">
                삭제
              </button>
            </div>
          </div>
          <p class="font-scripture text-sm text-stone-700 dark:text-stone-300 leading-relaxed truncate">${escapeHtml(item.targetText)}</p>
        </div>
      </article>
    `;
  }).join('');

  els.studyLogList.querySelectorAll('[data-select-sl]').forEach(chk => {
    chk.addEventListener('change', () => {
      const id = chk.dataset.selectSl;
      if (chk.checked) state.selectedStudyLogIds.add(id);
      else state.selectedStudyLogIds.delete(id);
      updateStudyLogSelectionUI(filtered);
    });
  });

  els.studyLogList.querySelectorAll('[data-toggle-sl-detail]').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-del-sl]')) return;
      const id = el.dataset.toggleSlDetail;
      const box = document.getElementById(`sl-detail-${id}`);
      const lbl = els.studyLogList.querySelector(`[data-toggle-sl-label="${id}"]`);
      if (!box) return;
      const isHidden = box.classList.toggle('hidden');
      if (lbl) lbl.textContent = isHidden ? '구절별 결과 보기 ▾' : '구절별 결과 접기 ▴';
    });
  });

  els.studyLogList.querySelectorAll('[data-del-sl]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.delSl;
      state.studyLogs = state.studyLogs.filter(l => l.id !== id);
      state.selectedStudyLogIds.delete(id);
      persistActiveUserData();
      renderStudyLogsView();
      showToast('공부 기록이 삭제되었습니다.');
    });
  });
}

// =========================================================================
// 9.65. Exam Mode (4. 시험보기) & Exam Log (시험 기록)
// =========================================================================
function formatElapsedSeconds(sec) {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatElapsedKorean(sec) {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}시간 ${mins}분 ${rem}초`;
  if (mins > 0) return `${mins}분 ${rem}초`;
  return `${rem}초`;
}

function stopExamTimer() {
  if (state.examTimerId) {
    clearInterval(state.examTimerId);
    state.examTimerId = null;
  }
}

function startExamTimer() {
  stopExamTimer();
  state.examStartTime = Date.now();
  els.examTimerDisplay.textContent = '00:00';
  state.examTimerId = setInterval(() => {
    if (!state.examStartTime) return;
    const elapsed = Math.floor((Date.now() - state.examStartTime) / 1000);
    els.examTimerDisplay.textContent = formatElapsedSeconds(elapsed);
  }, 1000);
}

function renderExamView(ch, forceReset = false) {
  const unitLabel = ch.requiresRef ? '구절' : '절';
  els.examChapterBadge.textContent = ch.title;
  els.examVerseCountBadge.textContent = `총 ${ch.verses.length}${unitLabel}`;

  const ctxKey = `${state.selectedCategory}::${ch.id}::${ch.verses.length}`;
  if (!forceReset && state.examContextKey === ctxKey && els.examVersesContainer.children.length === ch.verses.length) {
    return;
  }

  state.examContextKey = ctxKey;
  state.examSubmitted = false;
  els.examResultArea.classList.add('hidden');
  els.examResultArea.innerHTML = '';
  els.examActionBar.classList.remove('hidden');
  els.examSubmitBtn.disabled = false;

  els.examVersesContainer.innerHTML = ch.verses.map((rawV, idx) => {
    const vObj = normalizeVerseItem(rawV);
    const label = formatVerseHeading(ch, vObj, idx);

    return `
      <div class="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/90 dark:border-stone-800 p-4 sm:p-5 shadow-sm space-y-2.5" data-exam-card="${idx}">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200">
            ${escapeHtml(label)}
          </span>
          <div class="flex items-center gap-2">
            <button type="button" data-exam-voice="${idx}" title="음성으로 말씀 입력"
              class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-400 transition">
              <span>🎤 음성</span>
            </button>
            <span class="text-[11px] text-stone-400 dark:text-stone-500" data-exam-status="${idx}">미제출</span>
          </div>
        </div>
        <textarea rows="2" data-exam-input="${idx}" placeholder="${escapeHtml(label)} 말씀을 입력하세요 (Enter: 다음 구절 / Shift+Enter: 줄바꿈)"
          class="w-full rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-800/80 px-4 py-3 font-scripture text-base sm:text-lg text-stone-900 dark:text-stone-100 placeholder:font-sans placeholder:text-xs sm:placeholder:text-sm placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-600/40 resize-y"></textarea>
      </div>
    `;
  }).join('');

  els.examVersesContainer.querySelectorAll('[data-exam-voice]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (state.examSubmitted) return;
      const idx = btn.getAttribute('data-exam-voice');
      const textarea = els.examVersesContainer.querySelector(`[data-exam-input="${idx}"]`);
      if (textarea) toggleVoiceRecognition({ kind: 'exam', targetEl: textarea, btnEl: btn });
    });
  });

  els.examVersesContainer.querySelectorAll('[data-exam-input]').forEach(ta => {
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        const curIdx = Number(ta.getAttribute('data-exam-input'));
        const nextTa = els.examVersesContainer.querySelector(`[data-exam-input="${curIdx + 1}"]`);
        if (nextTa) {
          nextTa.focus();
          nextTa.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (els.examSubmitBtn && !els.examSubmitBtn.disabled) {
          els.examSubmitBtn.focus();
          els.examSubmitBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    });
  });

  startExamTimer();
}

function countMatchedWordsForVerse(targetText, userText) {
  const words = targetText.trim().split(/\s+/).filter(Boolean);
  const totalWords = words.length;
  const diff = computeCharDiff(targetText, userText);
  if (totalWords === 0) return { matchedWords: 0, totalWords: 0, diff };

  let offset = 0;
  let matchedWords = 0;
  words.forEach(w => {
    const cleanLen = stripSpaces(w).length;
    let wordOk = cleanLen > 0;
    for (let k = 0; k < cleanLen; k++) {
      if (!diff.targetMatched[offset + k]) {
        wordOk = false;
      }
    }
    if (wordOk) matchedWords++;
    offset += cleanLen;
  });
  return { matchedWords, totalWords, diff };
}

async function handleExamSubmit() {
  const ch = getCurrentChapter();
  if (!ch.isLoaded || state.examSubmitted) return;

  const emptyCount = ch.verses.reduce((cnt, _, idx) => {
    const inpEl = els.examVersesContainer.querySelector(`[data-exam-input="${idx}"]`);
    return cnt + (!inpEl || !stripSpaces(inpEl.value) ? 1 : 0);
  }, 0);

  if (emptyCount > 0) {
    const ok = await showConfirmModal({
      title: '미입력 구절 확인',
      message: `아직 입력하지 않은 구절이 ${emptyCount}개 있습니다.\n이대로 시험을 제출하고 채점할까요?`,
      confirmText: '이대로 제출',
      cancelText: '계속 작성'
    });
    if (!ok) {
      const firstEmpty = Array.from(els.examVersesContainer.querySelectorAll('[data-exam-input]'))
        .find(el => !stripSpaces(el.value));
      if (firstEmpty) {
        firstEmpty.focus();
        firstEmpty.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }
  }

  const elapsedSeconds = state.examStartTime
    ? Math.max(1, Math.floor((Date.now() - state.examStartTime) / 1000))
    : 0;
  stopVoiceRecognition();
  stopExamTimer();
  els.examTimerDisplay.textContent = formatElapsedSeconds(elapsedSeconds);
  state.examSubmitted = true;
  els.examVersesContainer.querySelectorAll('[data-exam-voice]').forEach(b => { b.disabled = true; b.classList.add('opacity-40', 'pointer-events-none'); });
  els.examSubmitBtn.disabled = true;

  let totalWordsAll = 0;
  let matchedWordsAll = 0;
  let exactVersesCount = 0;
  const verseResults = [];

  ch.verses.forEach((rawV, idx) => {
    const vObj = normalizeVerseItem(rawV);
    const hasRef = false;
    const label = formatVerseHeading(ch, vObj, idx);

    const inpEl = els.examVersesContainer.querySelector(`[data-exam-input="${idx}"]`);
    const userText = inpEl ? inpEl.value : '';
    if (inpEl) inpEl.disabled = true;

    const refOk = true;
    const inputRef = '';

    const { matchedWords, totalWords, diff } = countMatchedWordsForVerse(vObj.text, userText);
    totalWordsAll += totalWords;
    matchedWordsAll += matchedWords;

    const isVersePerfect = diff.isExact && refOk;
    if (isVersePerfect) exactVersesCount++;

    const statusBadge = els.examVersesContainer.querySelector(`[data-exam-status="${idx}"]`);
    if (statusBadge) {
      if (isVersePerfect) {
        statusBadge.className = 'text-xs font-bold text-emerald-600 dark:text-emerald-400';
        statusBadge.textContent = `✓ 정답 (${matchedWords}/${totalWords} 어절)`;
      } else {
        statusBadge.className = 'text-xs font-bold text-red-600 dark:text-red-400';
        statusBadge.textContent = `✕ 오답 (${matchedWords}/${totalWords} 어절)`;
      }
    }

    verseResults.push({
      verseLabel: label,
      isExact: isVersePerfect,
      textExact: diff.isExact,
      matchedWords,
      totalWords,
      hasRef,
      refOk,
      expectedRef: hasRef ? formatRefDisplay(vObj) : '',
      inputRef,
      targetText: vObj.text,
      userText,
      diff
    });
  });

  const pctRaw = totalWordsAll > 0 ? (matchedWordsAll / totalWordsAll) * 100 : 0;
  const percentStr = pctRaw.toFixed(1);
  const score = Math.round(pctRaw);

  // Save to examLogs
  const now = new Date();
  const dateStr = getLocalDateStr(now);
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const logEntry = {
    id: 'ex-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    date: dateStr,
    time: timeStr,
    category: ch.category,
    title: ch.title,
    totalVerses: ch.verses.length,
    exactVerses: exactVersesCount,
    matchedWords: matchedWordsAll,
    totalWords: totalWordsAll,
    percent: percentStr,
    score,
    elapsedSeconds,
    verseResults: verseResults.map(r => ({
      verseLabel: r.verseLabel,
      isExact: r.isExact,
      matchedWords: r.matchedWords,
      totalWords: r.totalWords,
      hasRef: r.hasRef,
      refOk: r.refOk,
      expectedRef: r.expectedRef,
      inputRef: r.inputRef,
      targetText: r.targetText,
      userText: r.userText
    }))
  };
  state.examLogs.unshift(logEntry);
  incrementCompletionCount(ch, 'exam');
  const examXp = Math.round(ch.verses.length * score * 2.5);
  if (examXp > 0) {
    awardMachineXp(examXp, 'exam', `${ch.title} (${score}점 · ${ch.verses.length}구절)`);
  }
  if (score === 100) {
    recordPerfectExamForDailyMission(ch.title, elapsedSeconds);
  }
  persistActiveUserData();

  // Render Result Summary + Per-verse diff
  const scoreColor = score === 100
    ? 'text-emerald-700 dark:text-emerald-300'
    : score >= 80
      ? 'text-amber-700 dark:text-amber-300'
      : 'text-red-700 dark:text-red-300';
  const cardTone = score === 100
    ? 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70'
    : score >= 80
      ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70'
      : 'bg-red-50/80 dark:bg-red-950/25 border-red-200 dark:border-red-900/60';

  const verseDetailsHtml = verseResults.map(r => {
    const badge = r.isExact
      ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">정답</span>`
      : `<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300">오답</span>`;
    const refBanner = (r.hasRef && !r.refOk)
      ? `<div class="rounded-lg px-3 py-1.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300"><strong>성경 장절 오류:</strong> 정답 ${escapeHtml(r.expectedRef)} · 입력: ${escapeHtml(r.inputRef)}</div>`
      : '';
    const diffBody = r.textExact
      ? `<p class="font-scripture text-sm sm:text-base text-emerald-800 dark:text-emerald-200 leading-relaxed">${escapeHtml(r.targetText)}</p>`
      : `
        <div class="space-y-1.5">
          <div class="rounded-lg p-2.5 bg-parchment-100/60 dark:bg-stone-800/60 border border-red-200/70 dark:border-red-900/40">
            <div class="text-[11px] font-semibold text-stone-400 mb-0.5">개역한글 정답</div>
            <p class="font-scripture text-sm sm:text-base leading-relaxed">${renderTargetWithRedErrors(r.targetText, r.diff.targetMatched)}</p>
          </div>
          <div class="rounded-lg p-2.5 bg-stone-50 dark:bg-stone-800/30 border border-stone-200/70 dark:border-stone-800">
            <div class="text-[11px] font-semibold text-stone-400 mb-0.5">내 입력</div>
            <p class="font-scripture text-sm sm:text-base leading-relaxed">${r.userText.trim() ? renderInputWithRedErrors(r.userText, r.diff.inputMatched) : '<span class="text-xs text-stone-400 font-sans">(입력 없음)</span>'}</p>
          </div>
        </div>
      `;
    return `
      <div class="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-4 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            ${badge}
            <span class="font-bold text-sm text-stone-900 dark:text-stone-100">${escapeHtml(r.verseLabel)}</span>
          </div>
          <span class="text-xs font-semibold text-stone-500 dark:text-stone-400">맞춘 어절: ${r.matchedWords} / ${r.totalWords}</span>
        </div>
        ${refBanner}
        ${diffBody}
      </div>
    `;
  }).join('');

  els.examResultArea.innerHTML = `
    <div class="rounded-2xl p-5 sm:p-6 border ${cardTone} space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p class="text-xs font-semibold text-stone-500 dark:text-stone-400">시험 채점 결과 · ${escapeHtml(ch.title)}</p>
          <div class="flex items-baseline gap-2 mt-1">
            <span class="text-3xl sm:text-4xl font-extrabold ${scoreColor}">${score}점</span>
            <span class="text-sm font-semibold text-stone-500 dark:text-stone-400">/ 100점</span>
          </div>
        </div>
        <div class="flex flex-wrap gap-3 text-xs sm:text-sm">
          <div class="bg-white/80 dark:bg-stone-900/80 rounded-xl px-3.5 py-2 border border-stone-200/80 dark:border-stone-700/70">
            <div class="text-[11px] text-stone-400">맞춘 어절</div>
            <div class="font-bold text-stone-900 dark:text-stone-100">${matchedWordsAll} / ${totalWordsAll} (${percentStr}%)</div>
          </div>
          <div class="bg-white/80 dark:bg-stone-900/80 rounded-xl px-3.5 py-2 border border-stone-200/80 dark:border-stone-700/70">
            <div class="text-[11px] text-stone-400">완벽 일치 구절</div>
            <div class="font-bold text-stone-900 dark:text-stone-100">${exactVersesCount} / ${ch.verses.length}</div>
          </div>
          <div class="bg-white/80 dark:bg-stone-900/80 rounded-xl px-3.5 py-2 border border-stone-200/80 dark:border-stone-700/70">
            <div class="text-[11px] text-stone-400">소요 시간</div>
            <div class="font-bold text-stone-900 dark:text-stone-100">${formatElapsedKorean(elapsedSeconds)}</div>
          </div>
        </div>
      </div>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" id="examGoLogBtn"
          class="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition">
          시험 기록 보기
        </button>
        <button type="button" id="examRetryBtn"
          class="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-amber-700 hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white transition">
          다시 시험보기
        </button>
      </div>
    </div>
    <div class="space-y-2.5">
      ${verseDetailsHtml}
    </div>
  `;
  els.examResultArea.classList.remove('hidden');
  els.examResultArea.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const retryBtn = document.getElementById('examRetryBtn');
  if (retryBtn) {
    retryBtn.addEventListener('click', () => renderExamView(getCurrentChapter(), true));
  }
  const goLogBtn = document.getElementById('examGoLogBtn');
  if (goLogBtn) {
    goLogBtn.addEventListener('click', () => {
      state.mode = 'examlog';
      renderAll();
    });
  }
  showToast(`시험 채점 완료! ${score}점 (${formatElapsedKorean(elapsedSeconds)})`);
}

function getFilteredExamLogs() {
  const cat = els.elCategoryFilter.value;
  const date = els.elDateFilter.value;
  const rawMin = els.elScoreMinInput.value.trim();
  const rawMax = els.elScoreMaxInput.value.trim();
  const minScore = rawMin !== '' && !Number.isNaN(Number(rawMin)) ? Number(rawMin) : 0;
  const maxScore = rawMax !== '' && !Number.isNaN(Number(rawMax)) ? Number(rawMax) : 100;

  return state.examLogs.filter(item => {
    if (cat !== 'ALL' && item.category !== cat) return false;
    if (date !== 'ALL' && item.date !== date) return false;
    const s = Number(item.score || 0);
    if (s < minScore || s > maxScore) return false;
    return true;
  });
}

function populateExamLogFilters() {
  const prevCat = els.elCategoryFilter.value;
  const prevDate = els.elDateFilter.value;

  const cats = Array.from(new Set([...DEFAULT_CATEGORIES, ...state.examLogs.map(l => l.category)]));
  els.elCategoryFilter.innerHTML = `<option value="ALL">전체</option>` +
    cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  els.elCategoryFilter.value = cats.includes(prevCat) ? prevCat : 'ALL';

  const dates = Array.from(new Set(state.examLogs.map(l => l.date))).sort((a, b) => b.localeCompare(a));
  els.elDateFilter.innerHTML = `<option value="ALL">전체</option>` +
    dates.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('');
  els.elDateFilter.value = dates.includes(prevDate) ? prevDate : 'ALL';
}

function updateExamLogSelectionUI(filtered) {
  const visibleIds = filtered.map(l => l.id);
  const selectedCount = visibleIds.filter(id => state.selectedExamLogIds.has(id)).length;
  els.deleteSelectedExamLogsBtn.disabled = selectedCount === 0;
  els.deleteSelectedExamLogsText.textContent = selectedCount > 0 ? `선택 삭제 (${selectedCount})` : '선택 삭제';
  els.selectAllExamLogsChk.checked = visibleIds.length > 0 && selectedCount === visibleIds.length;
}

function buildExamDetailRowsHtml(item) {
  return (item.verseResults || []).map(r => {
    const st = r.isExact
      ? '<span class="px-1.5 py-0.5 text-[11px] bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 font-bold">정답</span>'
      : '<span class="px-1.5 py-0.5 text-[11px] bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 font-bold">오답</span>';

    let wrongDetailHtml = '';
    if (!r.isExact) {
      const refErrHtml = (r.hasRef && !r.refOk)
        ? `<div class="px-2.5 py-1.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-[11px] text-red-700 dark:text-red-300"><strong>성경 장절 오류:</strong> 정답 ${escapeHtml(r.expectedRef || '')} · 내 입력: ${escapeHtml(r.inputRef || '(입력 없음)')}</div>`
        : '';
      let diffHtml = '';
      if (r.targetText) {
        const diff = computeCharDiff(r.targetText, r.userText || '');
        const userInputRendered = (r.userText && r.userText.trim())
          ? renderInputWithRedErrors(r.userText, diff.inputMatched)
          : '<span class="text-xs text-stone-400 font-sans">(입력 없음)</span>';
        diffHtml = `
          <div class="space-y-1.5">
            <div class="p-2.5 bg-parchment-100/70 dark:bg-stone-800/70 border border-red-200/70 dark:border-red-900/40">
              <div class="text-[11px] font-semibold text-stone-400 mb-0.5">개역한글 정답</div>
              <p class="font-scripture text-sm leading-relaxed">${renderTargetWithRedErrors(r.targetText, diff.targetMatched)}</p>
            </div>
            <div class="p-2.5 bg-stone-50 dark:bg-stone-800/40 border border-stone-200/70 dark:border-stone-800">
              <div class="text-[11px] font-semibold text-stone-400 mb-0.5">내 입력</div>
              <p class="font-scripture text-sm leading-relaxed">${userInputRendered}</p>
            </div>
          </div>
        `;
      }
      if (refErrHtml || diffHtml) {
        wrongDetailHtml = `<div class="mt-2 space-y-1.5 pl-1">${refErrHtml}${diffHtml}</div>`;
      }
    }

    return `
      <div class="py-2 border-b border-stone-100 dark:border-stone-800 last:border-b-0">
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-2">
            ${st}
            <span class="font-semibold text-stone-800 dark:text-stone-200">${escapeHtml(r.verseLabel)}</span>
          </div>
          <span class="text-stone-500 dark:text-stone-400">${r.matchedWords} / ${r.totalWords} 어절</span>
        </div>
        ${wrongDetailHtml}
      </div>
    `;
  }).join('');
}

function renderExamLogsView() {
  populateExamLogFilters();
  const filtered = getFilteredExamLogs();
  updateExamLogSelectionUI(filtered);

  if (filtered.length === 0) {
    els.examLogList.innerHTML = `
      <div class="bg-white dark:bg-stone-900 rounded-2xl border border-dashed border-stone-300 dark:border-stone-700 p-10 text-center space-y-2">
        <p class="text-sm font-semibold text-stone-600 dark:text-stone-300">저장된 시험 기록이 없습니다.</p>
        <p class="text-xs text-stone-400 dark:text-stone-500">4. 시험보기에서 전체 구절을 입력하고 제출하면 점수·어절 비율·소요 시간이 자동으로 기록됩니다.</p>
      </div>
    `;
    return;
  }

  els.examLogList.innerHTML = filtered.map(item => {
    const checked = state.selectedExamLogIds.has(item.id) ? 'checked' : '';
    const scoreBadgeCls = item.score === 100
      ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
      : item.score >= 80
        ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300'
        : 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300';

    const hasDetails = Array.isArray(item.verseResults) && item.verseResults.length > 0;
    const wrongCount = Math.max(0, (item.totalVerses || 0) - (item.exactVerses || 0));
    const closedLabel = wrongCount > 0 ? `구절별 결과 · 오답 ${wrongCount}건 자세히 보기 ▾` : '구절별 결과 펼치기 ▾';

    return `
      <article class="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/90 dark:border-stone-800 p-4 shadow-sm flex items-start gap-3">
        <input type="checkbox" data-select-el="${escapeHtml(item.id)}" ${checked}
          class="mt-1 rounded accent-amber-700 cursor-pointer shrink-0" />
        <div class="flex-1 min-w-0 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2.5 py-0.5 rounded-lg text-xs font-extrabold ${scoreBadgeCls}">${item.score}점</span>
              <span class="text-xs font-semibold text-stone-500 dark:text-stone-400">${escapeHtml(item.category)}</span>
              <span class="font-bold text-sm text-stone-900 dark:text-stone-100">${escapeHtml(item.title)}</span>
            </div>
            <div class="flex items-center gap-2.5 shrink-0">
              <span class="text-xs text-stone-400 dark:text-stone-500">${escapeHtml(item.date)} ${escapeHtml(item.time)}</span>
              <button type="button" data-del-el="${escapeHtml(item.id)}"
                class="px-2 py-1 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition">
                삭제
              </button>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-3 text-xs text-stone-600 dark:text-stone-300">
            <span>맞춘 어절: <strong>${item.matchedWords} / ${item.totalWords}</strong> (${escapeHtml(item.percent)}%)</span>
            <span>일치 구절: <strong>${item.exactVerses} / ${item.totalVerses}</strong></span>
            <span>소요 시간: <strong>${formatElapsedKorean(item.elapsedSeconds)}</strong></span>
          </div>
          ${hasDetails ? `
            <div>
              <button type="button" data-toggle-el-detail="${escapeHtml(item.id)}" data-closed-label="${escapeHtml(closedLabel)}"
                class="text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:underline">
                ${escapeHtml(closedLabel)}
              </button>
              <div id="el-detail-${escapeHtml(item.id)}" data-loaded="false" class="hidden mt-2 rounded-xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200/70 dark:border-stone-700/70 px-3 py-2"></div>
            </div>
          ` : ''}
        </div>
      </article>
    `;
  }).join('');

  els.examLogList.querySelectorAll('[data-select-el]').forEach(chk => {
    chk.addEventListener('change', () => {
      const id = chk.dataset.selectEl;
      if (chk.checked) state.selectedExamLogIds.add(id);
      else state.selectedExamLogIds.delete(id);
      updateExamLogSelectionUI(filtered);
    });
  });

  els.examLogList.querySelectorAll('[data-toggle-el-detail]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleElDetail;
      const box = document.getElementById(`el-detail-${id}`);
      if (!box) return;
      if (box.dataset.loaded !== 'true') {
        const logItem = filtered.find(l => l.id === id);
        box.innerHTML = logItem ? buildExamDetailRowsHtml(logItem) : '';
        box.dataset.loaded = 'true';
      }
      const isHidden = box.classList.toggle('hidden');
      btn.textContent = isHidden ? (btn.dataset.closedLabel || '구절별 결과 펼치기 ▾') : '구절별 결과 접기 ▴';
    });
  });

  els.examLogList.querySelectorAll('[data-del-el]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delEl;
      state.examLogs = state.examLogs.filter(l => l.id !== id);
      state.selectedExamLogIds.delete(id);
      persistActiveUserData();
      renderExamLogsView();
      showToast('시험 기록이 삭제되었습니다.');
    });
  });
}

// =========================================================================
// 9.68. Memorize Machine (암송 머신 키우기) XP & Level System
// =========================================================================
const XP_PER_LEVEL = 10000;

function getMachineLevelInfo(totalXp) {
  const xp = Math.max(0, Math.floor(totalXp || 0));
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const inLevelXp = xp % XP_PER_LEVEL;
  const remainingXp = XP_PER_LEVEL - inLevelXp;
  const pct = ((inLevelXp / XP_PER_LEVEL) * 100).toFixed(1);
  return { xp, level, inLevelXp, remainingXp, pct };
}

const MACHINE_TIERS = [
  { idx: 0, minLv: 1, range: 'Lv.1 ~ 10', title: '기계식 암송 타자기', desc: '한 글자씩 물리적으로 정성껏 두드리며 시작하는 입문 단계입니다.' },
  { idx: 1, minLv: 11, range: 'Lv.11 ~ 20', title: '고속 암송 복사기', desc: '말씀을 빠르고 정확하게 복제·출력하는 단계입니다.' },
  { idx: 2, minLv: 21, range: 'Lv.21 ~ 30', title: '광학 암송 스캐너', desc: '본문을 눈으로 즉시 스캔해 빠르게 읽어내는 단계입니다.' },
  { idx: 3, minLv: 31, range: 'Lv.31 ~ 40', title: '고성능 암송 프로세서', desc: '디지털 연산과 기억 저장이 본격화되는 단계입니다.' },
  { idx: 4, minLv: 41, range: 'Lv.41 ~ 50', title: '프로토타입 암송 머신', desc: '첫 번째 암송 머신 시제품이 가동되기 시작했습니다.' },
  { idx: 5, minLv: 51, range: 'Lv.51 ~ 60', title: '스탠다드 암송 머신', desc: '안정성이 검증된 표준 양산형 암송 머신입니다.' },
  { idx: 6, minLv: 61, range: 'Lv.61 ~ 70', title: '어드밴스드 암송 머신', desc: '고효율 연산이 탑재된 상위 업그레이드 모델입니다.' },
  { idx: 7, minLv: 71, range: 'Lv.71 ~ 80', title: '워크스테이션 암송 머신', desc: '장·권 단위 암송과 시험을 거뜬히 처리하는 전문가용 장비입니다.' },
  { idx: 8, minLv: 81, range: 'Lv.81 ~ 90', title: '슈퍼코어 암송 머신', desc: '초고속 병렬 처리 아키텍처를 갖춘 최상급 암송 머신입니다.' },
  { idx: 9, minLv: 91, range: 'Lv.91 ~ 100', title: '퀀텀 암송 머신', desc: '기계 스펙의 한계에 도달한 최상위 양자 연산 암송 머신입니다.' },
  { idx: 10, minLv: 101, range: 'Lv.101 ~', title: '예수님을 닮아가는 사람', desc: '모든 기계를 초월하여 말씀이 삶 속에서 살아 숨 쉬는 경지입니다.' }
];

function getMachineTierInfo(level) {
  for (let i = MACHINE_TIERS.length - 1; i >= 0; i--) {
    if (level >= MACHINE_TIERS[i].minLv) return MACHINE_TIERS[i];
  }
  return MACHINE_TIERS[0];
}

function getMachineArtworkSvg(tierIdx, sizeClass = 'w-36 h-36') {
  const svgs = [
    // 0: 1~10 기계식 암송 타자기 (2.5D flat retro typewriter + animated paper & keys)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="기계식 암송 타자기">
      <ellipse cx="80" cy="144" rx="48" ry="6" fill="#292524" class="m-shadow"/>
      <g class="m-bob">
        <g class="m-paper-type">
          <rect x="52" y="24" width="58" height="44" fill="#FAF7F0" stroke="#D6D3D1" stroke-width="1.5"/>
          <rect x="60" y="34" width="38" height="3.5" fill="#78716C"/>
          <rect x="60" y="42" width="42" height="3.5" fill="#78716C"/>
          <rect x="60" y="50" width="28" height="3.5" fill="#B45309"/>
        </g>
        <!-- Roller -->
        <rect x="34" y="60" width="92" height="13" fill="#4D4D4D"/>
        <rect x="28" y="62" width="8" height="9" fill="#636363"/>
        <rect x="124" y="62" width="8" height="9" fill="#636363"/>
        <!-- 2.5D Body -->
        <rect x="26" y="72" width="22" height="60" fill="#6E6E6E"/>
        <rect x="48" y="72" width="86" height="60" fill="#949494"/>
        <rect x="48" y="72" width="86" height="18" fill="#828282"/>
        <!-- Signature LEDs + Visor Slot -->
        <circle cx="59" cy="81" r="4" fill="#5E9B47" class="m-led-g"/>
        <circle cx="71" cy="81" r="4" fill="#A63A2B" class="m-led-r"/>
        <rect x="88" y="77" width="36" height="8" fill="#231A15"/>
        <!-- Keys -->
        <rect x="54" y="96" width="11" height="8" fill="#4D4D4D" class="m-key-1"/>
        <rect x="68" y="96" width="11" height="8" fill="#4D4D4D" class="m-key-2"/>
        <rect x="82" y="96" width="11" height="8" fill="#4D4D4D" class="m-key-3"/>
        <rect x="96" y="96" width="11" height="8" fill="#4D4D4D" class="m-key-1"/>
        <rect x="110" y="96" width="11" height="8" fill="#4D4D4D" class="m-key-2"/>
        <rect x="60" y="108" width="11" height="8" fill="#636363" class="m-key-3"/>
        <rect x="74" y="108" width="11" height="8" fill="#636363" class="m-key-1"/>
        <rect x="88" y="108" width="11" height="8" fill="#636363" class="m-key-2"/>
        <rect x="102" y="108" width="11" height="8" fill="#636363" class="m-key-3"/>
        <rect x="64" y="120" width="46" height="7" fill="#3F3F46" class="m-key-2"/>
      </g>
    </svg>`,

    // 1: 11~20 고속 암송 복사기 (2.5D copier + sliding output paper + scan glow)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="고속 암송 복사기">
      <ellipse cx="78" cy="145" rx="46" ry="6" fill="#292524" class="m-shadow"/>
      <g class="m-bob">
        <!-- Output paper tray & sliding page -->
        <rect x="112" y="82" width="24" height="5" fill="#636363"/>
        <g class="m-paper-slide">
          <rect x="110" y="68" width="28" height="14" fill="#FAF7F0" stroke="#D6D3D1" stroke-width="1.2"/>
          <rect x="114" y="72" width="18" height="2.5" fill="#78716C"/>
          <rect x="114" y="77" width="13" height="2.5" fill="#B45309"/>
        </g>
        <!-- Top lid & glass slit -->
        <rect x="34" y="34" width="20" height="12" fill="#575757"/>
        <rect x="54" y="34" width="62" height="12" fill="#7D7D7D"/>
        <rect x="54" y="46" width="62" height="5" fill="#1F2A1E"/>
        <rect x="58" y="47" width="18" height="3" fill="#4ADE80" class="m-visor-scan"/>
        <!-- Main 2.5D Copier Cabinet -->
        <rect x="34" y="51" width="20" height="84" fill="#6E6E6E"/>
        <rect x="54" y="51" width="62" height="84" fill="#949494"/>
        <!-- Control panel -->
        <circle cx="65" cy="64" r="4.5" fill="#5E9B47" class="m-led-g"/>
        <circle cx="78" cy="64" r="4.5" fill="#A63A2B" class="m-led-r"/>
        <rect x="88" y="58" width="22" height="12" fill="#1F2A1E"/>
        <!-- Paper drawers -->
        <rect x="60" y="80" width="50" height="20" fill="#828282"/>
        <rect x="78" y="88" width="14" height="4" fill="#4D4D4D"/>
        <rect x="60" y="106" width="50" height="20" fill="#828282"/>
        <rect x="78" y="114" width="14" height="4" fill="#4D4D4D"/>
        <!-- Caster wheels -->
        <rect x="42" y="135" width="10" height="7" fill="#4D4D4D"/>
        <rect x="100" y="135" width="10" height="7" fill="#4D4D4D"/>
      </g>
    </svg>`,

    // 2: 21~30 광학 암송 스캐너 (2.5D scanner head + sweeping laser beam over Bible)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="광학 암송 스캐너">
      <ellipse cx="80" cy="145" rx="48" ry="6" fill="#292524" class="m-shadow"/>
      <g class="m-bob">
        <!-- Vertical Pillar -->
        <rect x="34" y="34" width="14" height="92" fill="#6E6E6E"/>
        <rect x="48" y="34" width="10" height="92" fill="#8A8A8A"/>
        <!-- Optical Head -->
        <rect x="34" y="28" width="22" height="22" fill="#6E6E6E"/>
        <rect x="56" y="28" width="72" height="22" fill="#949494"/>
        <rect x="68" y="35" width="46" height="8" fill="#231A15"/>
        <circle cx="63" cy="39" r="3" fill="#5E9B47" class="m-led-g"/>
        <!-- Sweeping Optical Beam -->
        <g class="m-scan-beam">
          <polygon points="66,50 74,50 82,114 58,114" fill="#22C55E" opacity="0.24"/>
          <rect x="68" y="50" width="3" height="64" fill="#4ADE80" opacity="0.85"/>
        </g>
        <!-- Open Scripture on Bed -->
        <rect x="60" y="106" width="32" height="12" fill="#FAF7F0" stroke="#D6D3D1" stroke-width="1"/>
        <rect x="92" y="106" width="32" height="12" fill="#FAF7F0" stroke="#D6D3D1" stroke-width="1"/>
        <rect x="65" y="110" width="20" height="2.5" fill="#78716C"/>
        <rect x="97" y="110" width="20" height="2.5" fill="#78716C"/>
        <!-- Scanner Base -->
        <rect x="28" y="118" width="20" height="20" fill="#6E6E6E"/>
        <rect x="48" y="118" width="84" height="20" fill="#949494"/>
        <circle cx="60" cy="128" r="3.5" fill="#5E9B47" class="m-led-g"/>
        <circle cx="70" cy="128" r="3.5" fill="#A63A2B" class="m-led-r"/>
        <rect x="98" y="124" width="26" height="8" fill="#1F2A1E"/>
      </g>
    </svg>`,

    // 3: 31~40 고성능 암송 프로세서 (2.5D retro CPU tower + blinking data & rising pulses)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="고성능 암송 프로세서">
      <ellipse cx="80" cy="146" rx="44" ry="6" fill="#292524" class="m-shadow"/>
      <g class="m-bob">
        <!-- Data Pulse Motes -->
        <rect x="64" y="16" width="5" height="5" fill="#5E9B47" class="m-mote-1"/>
        <rect x="82" y="12" width="5" height="5" fill="#D97706" class="m-mote-2"/>
        <rect x="100" y="18" width="5" height="5" fill="#5E9B47" class="m-mote-3"/>
        <!-- Top Heatsink Fins -->
        <rect x="58" y="28" width="8" height="10" fill="#4D4D4D"/>
        <rect x="72" y="28" width="8" height="10" fill="#4D4D4D"/>
        <rect x="86" y="28" width="8" height="10" fill="#4D4D4D"/>
        <rect x="100" y="28" width="8" height="10" fill="#4D4D4D"/>
        <!-- 2.5D Processor Tower -->
        <rect x="34" y="38" width="24" height="100" fill="#6E6E6E"/>
        <rect x="58" y="38" width="68" height="100" fill="#949494"/>
        <!-- Top Monitor Bay -->
        <rect x="66" y="48" width="52" height="28" fill="#1F2A1E"/>
        <rect x="72" y="55" width="18" height="3.5" fill="#4ADE80" class="m-visor-scan"/>
        <rect x="72" y="63" width="30" height="3.5" fill="#86EFAC" opacity="0.6"/>
        <!-- Status LEDs -->
        <circle cx="72" cy="88" r="5" fill="#5E9B47" class="m-led-g"/>
        <circle cx="86" cy="88" r="5" fill="#A63A2B" class="m-led-r"/>
        <rect x="98" y="84" width="20" height="8" fill="#4D4D4D"/>
        <!-- Cooling Vents -->
        <rect x="66" y="102" width="52" height="5" fill="#525252"/>
        <rect x="66" y="111" width="52" height="5" fill="#525252"/>
        <rect x="66" y="120" width="52" height="5" fill="#525252"/>
      </g>
    </svg>`,

    // 4: 41~50 프로토타입 암송 머신 (FAITHFUL ANIMATED RECREATION OF UPLOADED image_93ca86.png!)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="프로토타입 암송 머신">
      <ellipse cx="80" cy="148" rx="40" ry="6" fill="#292524" class="m-shadow"/>
      <!-- Walking Legs -->
      <g class="m-leg-l">
        <path d="M68 112 Q60 126 52 136" stroke="#D1D1D1" stroke-width="12" stroke-linecap="butt" fill="none"/>
        <rect x="40" y="132" width="19" height="6" transform="rotate(26 49 135)" fill="#636363"/>
      </g>
      <g class="m-leg-r">
        <path d="M94 112 Q102 126 108 139" stroke="#D1D1D1" stroke-width="12" stroke-linecap="butt" fill="none"/>
        <rect x="98" y="137" width="19" height="6" transform="rotate(-18 107 140)" fill="#636363"/>
      </g>
      <!-- Right Arm (behind torso) -->
      <g class="m-arm-r">
        <path d="M108 79 Q120 88 122 103" stroke="#D1D1D1" stroke-width="11" stroke-linecap="round" fill="none"/>
        <path d="M119 101 A9 9 0 1 1 128 112" stroke="#636363" stroke-width="4.5" stroke-linecap="round" fill="none"/>
      </g>
      <!-- Torso & Head Group -->
      <g class="m-bob">
        <!-- Head (exact 2.5D grey boxy head + dark visor) -->
        <rect x="44" y="14" width="22" height="47" fill="#6E6E6E"/>
        <rect x="66" y="14" width="52" height="47" fill="#949494"/>
        <rect x="74" y="31" width="37" height="8" rx="1.5" fill="#231A15"/>
        <!-- Neck -->
        <rect x="63" y="61" width="35" height="6" fill="#4D4D4D"/>
        <!-- Torso -->
        <rect x="49" y="67" width="20" height="48" fill="#6E6E6E"/>
        <rect x="69" y="67" width="42" height="48" fill="#949494"/>
        <!-- Chest Green/Red Buttons + Dark Screen -->
        <circle cx="77" cy="79" r="4.5" fill="#5E9B47" class="m-led-g"/>
        <circle cx="77" cy="91" r="4.5" fill="#A63A2B" class="m-led-r"/>
        <rect x="86" y="79" width="20" height="14" fill="#1F2A1E"/>
        <!-- Left Arm (in front of torso side) -->
        <g class="m-arm-l">
          <path d="M56 76 Q44 92 43 108" stroke="#D1D1D1" stroke-width="12" stroke-linecap="round" fill="none"/>
          <path d="M45 107 A9 9 0 1 0 34 114" stroke="#636363" stroke-width="4.5" stroke-linecap="round" fill="none"/>
        </g>
      </g>
    </svg>`,

    // 5: 51~60 스탠다드 암송 머신 (Upgraded steel-slate robot + antenna beacon + visor scan)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="스탠다드 암송 머신">
      <ellipse cx="80" cy="148" rx="40" ry="6" fill="#292524" class="m-shadow"/>
      <g class="m-leg-l">
        <path d="M68 113 Q60 127 53 137" stroke="#CBD5E1" stroke-width="12" fill="none"/>
        <rect x="41" y="133" width="20" height="6" transform="rotate(24 51 136)" fill="#475569"/>
      </g>
      <g class="m-leg-r">
        <path d="M94 113 Q102 127 108 139" stroke="#CBD5E1" stroke-width="12" fill="none"/>
        <rect x="98" y="137" width="20" height="6" transform="rotate(-16 108 140)" fill="#475569"/>
      </g>
      <g class="m-arm-r">
        <path d="M108 80 Q121 90 122 104" stroke="#CBD5E1" stroke-width="11" stroke-linecap="round" fill="none"/>
        <path d="M119 102 A9 9 0 1 1 128 113" stroke="#475569" stroke-width="4.5" stroke-linecap="round" fill="none"/>
      </g>
      <g class="m-bob">
        <!-- Antenna -->
        <rect x="86" y="7" width="4" height="11" fill="#475569"/>
        <circle cx="88" cy="7" r="4" fill="#F59E0B" class="m-led-g"/>
        <!-- Head -->
        <rect x="44" y="18" width="22" height="45" fill="#5C6675"/>
        <rect x="66" y="18" width="52" height="45" fill="#8492A6"/>
        <rect x="74" y="34" width="37" height="9" fill="#1E293B"/>
        <rect x="76" y="36" width="11" height="5" fill="#4ADE80" class="m-visor-scan"/>
        <!-- Neck -->
        <rect x="63" y="63" width="35" height="6" fill="#334155"/>
        <!-- Torso -->
        <rect x="49" y="69" width="20" height="46" fill="#5C6675"/>
        <rect x="69" y="69" width="42" height="46" fill="#8492A6"/>
        <circle cx="77" cy="81" r="4.5" fill="#5E9B47" class="m-led-g"/>
        <circle cx="77" cy="93" r="4.5" fill="#A63A2B" class="m-led-r"/>
        <rect x="86" y="80" width="20" height="15" fill="#0F172A"/>
        <rect x="89" y="86" width="14" height="3" fill="#38BDF8" class="m-led-g"/>
        <g class="m-arm-l">
          <path d="M56 78 Q44 93 43 108" stroke="#CBD5E1" stroke-width="12" stroke-linecap="round" fill="none"/>
          <path d="M45 107 A9 9 0 1 0 34 114" stroke="#475569" stroke-width="4.5" stroke-linecap="round" fill="none"/>
        </g>
      </g>
    </svg>`,

    // 6: 61~70 어드밴스드 암송 머신 (Metallic slate & gold trim + twin ear pods + amber visor)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="어드밴스드 암송 머신">
      <ellipse cx="80" cy="148" rx="42" ry="6" fill="#292524" class="m-shadow"/>
      <g class="m-leg-l">
        <path d="M67 113 Q59 127 52 138" stroke="#94A3B8" stroke-width="12" fill="none"/>
        <rect x="40" y="134" width="21" height="7" transform="rotate(22 50 137)" fill="#334155"/>
      </g>
      <g class="m-leg-r">
        <path d="M95 113 Q103 127 109 139" stroke="#94A3B8" stroke-width="12" fill="none"/>
        <rect x="98" y="137" width="21" height="7" transform="rotate(-16 108 140)" fill="#334155"/>
      </g>
      <g class="m-arm-r">
        <path d="M110 80 Q123 90 124 104" stroke="#94A3B8" stroke-width="11" stroke-linecap="round" fill="none"/>
        <path d="M121 102 A9 9 0 1 1 130 113" stroke="#B45309" stroke-width="4.5" stroke-linecap="round" fill="none"/>
      </g>
      <g class="m-bob">
        <!-- Twin Antennas -->
        <rect x="40" y="29" width="6" height="18" fill="#B45309"/>
        <rect x="118" y="29" width="6" height="18" fill="#D97706"/>
        <!-- Head -->
        <rect x="46" y="16" width="21" height="45" fill="#475569"/>
        <rect x="67" y="16" width="51" height="45" fill="#64748B"/>
        <rect x="67" y="16" width="51" height="5" fill="#D97706"/>
        <rect x="74" y="32" width="38" height="10" fill="#1E293B"/>
        <rect x="77" y="35" width="12" height="4" fill="#FBBF24" class="m-visor-scan"/>
        <!-- Neck -->
        <rect x="64" y="61" width="34" height="6" fill="#334155"/>
        <!-- Torso -->
        <rect x="48" y="67" width="21" height="48" fill="#475569"/>
        <rect x="69" y="67" width="44" height="48" fill="#64748B"/>
        <rect x="69" y="67" width="44" height="4" fill="#D97706"/>
        <circle cx="77" cy="81" r="4" fill="#5E9B47" class="m-led-g"/>
        <circle cx="77" cy="92" r="4" fill="#F59E0B" class="m-led-r"/>
        <rect x="86" y="78" width="22" height="18" fill="#0F172A"/>
        <rect x="89" y="88" width="4" height="5" fill="#FBBF24" class="m-key-1"/>
        <rect x="95" y="84" width="4" height="9" fill="#38BDF8" class="m-key-2"/>
        <rect x="101" y="86" width="4" height="7" fill="#4ADE80" class="m-key-3"/>
        <g class="m-arm-l">
          <rect x="42" y="69" width="14" height="12" fill="#D97706"/>
          <path d="M52 79 Q42 93 41 108" stroke="#94A3B8" stroke-width="12" stroke-linecap="round" fill="none"/>
          <path d="M43 107 A9 9 0 1 0 32 114" stroke="#B45309" stroke-width="4.5" stroke-linecap="round" fill="none"/>
        </g>
      </g>
    </svg>`,

    // 7: 71~80 워크스테이션 암송 머신 (Heavy-duty pro machine + dual console + sensor bar)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="워크스테이션 암송 머신">
      <ellipse cx="80" cy="148" rx="46" ry="6" fill="#292524" class="m-shadow"/>
      <g class="m-leg-l">
        <rect x="57" y="114" width="15" height="24" fill="#64748B"/>
        <rect x="52" y="135" width="23" height="8" fill="#334155"/>
      </g>
      <g class="m-leg-r">
        <rect x="90" y="114" width="15" height="24" fill="#64748B"/>
        <rect x="88" y="135" width="23" height="8" fill="#334155"/>
      </g>
      <g class="m-arm-r">
        <rect x="114" y="69" width="14" height="14" fill="#334155"/>
        <path d="M122 83 Q130 96 127 109" stroke="#94A3B8" stroke-width="11" stroke-linecap="round" fill="none"/>
        <path d="M124 107 A9 9 0 1 1 133 117" stroke="#D97706" stroke-width="4.5" stroke-linecap="round" fill="none"/>
      </g>
      <g class="m-bob">
        <!-- Top Sensor Bar -->
        <rect x="64" y="10" width="44" height="7" fill="#334155"/>
        <circle cx="72" cy="13.5" r="2.5" fill="#38BDF8" class="m-led-g"/>
        <circle cx="100" cy="13.5" r="2.5" fill="#F59E0B" class="m-led-r"/>
        <!-- Head -->
        <rect x="44" y="19" width="22" height="42" fill="#334155"/>
        <rect x="66" y="19" width="54" height="42" fill="#475569"/>
        <rect x="73" y="31" width="40" height="12" fill="#0F172A"/>
        <rect x="76" y="34" width="14" height="6" fill="#38BDF8" class="m-visor-scan"/>
        <!-- Neck -->
        <rect x="63" y="61" width="38" height="6" fill="#1E293B"/>
        <!-- Wide Workstation Torso -->
        <rect x="42" y="67" width="22" height="49" fill="#334155"/>
        <rect x="64" y="67" width="52" height="49" fill="#475569"/>
        <rect x="64" y="67" width="52" height="5" fill="#F59E0B"/>
        <!-- Dual Console Display -->
        <rect x="70" y="77" width="40" height="16" fill="#0F172A"/>
        <rect x="74" y="81" width="12" height="3" fill="#4ADE80"/>
        <rect x="74" y="86" width="22" height="3" fill="#38BDF8"/>
        <rect x="92" y="81" width="14" height="3" fill="#FBBF24" class="m-led-g"/>
        <circle cx="75" cy="103" r="4" fill="#5E9B47" class="m-led-g"/>
        <circle cx="87" cy="103" r="4" fill="#F59E0B" class="m-led-r"/>
        <circle cx="99" cy="103" r="4" fill="#38BDF8" class="m-led-g"/>
        <g class="m-arm-l">
          <rect x="34" y="69" width="14" height="14" fill="#334155"/>
          <path d="M42 83 Q34 96 36 109" stroke="#94A3B8" stroke-width="11" stroke-linecap="round" fill="none"/>
          <path d="M38 107 A9 9 0 1 0 28 116" stroke="#D97706" stroke-width="4.5" stroke-linecap="round" fill="none"/>
        </g>
      </g>
    </svg>`,

    // 8: 81~90 슈퍼코어 암송 머신 (Dark titanium + pulsing gold reactor core + hovering thrusters)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="슈퍼코어 암송 머신">
      <ellipse cx="80" cy="148" rx="40" ry="5.5" fill="#B45309" class="m-shadow-hover"/>
      <g class="m-hover">
        <!-- Shoulder Wing Fins -->
        <polygon points="44,70 24,58 34,82" fill="#D97706"/>
        <polygon points="116,70 136,58 126,82" fill="#F59E0B"/>
        <!-- Thruster Flames -->
        <polygon points="62,126 70,126 66,141" fill="#F59E0B" class="m-led-g"/>
        <polygon points="90,126 98,126 94,141" fill="#38BDF8" class="m-led-r"/>
        <!-- Hovering Legs -->
        <rect x="59" y="110" width="14" height="17" fill="#334155"/>
        <rect x="87" y="110" width="14" height="17" fill="#334155"/>
        <!-- Right Arm -->
        <g class="m-arm-r">
          <path d="M112 78 Q125 89 124 103" stroke="#64748B" stroke-width="11" stroke-linecap="round" fill="none"/>
          <path d="M121 101 A9 9 0 1 1 130 112" stroke="#F59E0B" stroke-width="4.5" stroke-linecap="round" fill="none"/>
        </g>
        <!-- Head -->
        <rect x="46" y="15" width="20" height="44" fill="#1E293B"/>
        <rect x="66" y="15" width="50" height="44" fill="#334155"/>
        <rect x="66" y="15" width="50" height="5" fill="#F59E0B"/>
        <rect x="73" y="30" width="37" height="10" fill="#020617"/>
        <rect x="76" y="33" width="15" height="4" fill="#38BDF8" class="m-visor-scan"/>
        <!-- Neck -->
        <rect x="64" y="59" width="34" height="6" fill="#0F172A"/>
        <!-- Torso + Super Core -->
        <rect x="46" y="65" width="20" height="46" fill="#1E293B"/>
        <rect x="66" y="65" width="48" height="46" fill="#334155"/>
        <circle cx="90" cy="88" r="13" fill="#0F172A" stroke="#F59E0B" stroke-width="2.5"/>
        <circle cx="90" cy="88" r="7.5" fill="#FBBF24" class="m-core-pulse"/>
        <circle cx="90" cy="88" r="3.5" fill="#FFFBEB"/>
        <!-- Left Arm -->
        <g class="m-arm-l">
          <path d="M50 78 Q38 89 39 103" stroke="#64748B" stroke-width="11" stroke-linecap="round" fill="none"/>
          <path d="M41 101 A9 9 0 1 0 31 111" stroke="#F59E0B" stroke-width="4.5" stroke-linecap="round" fill="none"/>
        </g>
      </g>
    </svg>`,

    // 9: 91~100 퀀텀 암송 머신 (Platinum-white & gold + rotating quantum orbit rings)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="퀀텀 암송 머신">
      <ellipse cx="80" cy="148" rx="38" ry="5" fill="#0284C7" class="m-shadow-hover"/>
      <!-- Rotating Quantum Rings -->
      <g class="m-orbit-1">
        <ellipse cx="80" cy="76" rx="64" ry="20" transform="rotate(-24 80 76)" fill="none" stroke="#38BDF8" stroke-width="2" stroke-dasharray="10 6"/>
        <circle cx="138" cy="50" r="4" fill="#38BDF8"/>
      </g>
      <g class="m-orbit-2">
        <ellipse cx="80" cy="76" rx="62" ry="19" transform="rotate(24 80 76)" fill="none" stroke="#F59E0B" stroke-width="2" stroke-dasharray="8 6"/>
        <circle cx="24" cy="52" r="4" fill="#F59E0B"/>
      </g>
      <g class="m-hover">
        <!-- Floating Legs -->
        <rect x="61" y="110" width="12" height="16" fill="#CBD5E1"/>
        <rect x="87" y="110" width="12" height="16" fill="#CBD5E1"/>
        <rect x="63" y="127" width="8" height="4" fill="#38BDF8" class="m-led-g"/>
        <rect x="89" y="127" width="8" height="4" fill="#38BDF8" class="m-led-r"/>
        <!-- Arms -->
        <g class="m-arm-r">
          <path d="M111 78 Q123 89 122 103" stroke="#E2E8F0" stroke-width="10" stroke-linecap="round" fill="none"/>
          <path d="M119 101 A8.5 8.5 0 1 1 127 111" stroke="#0284C7" stroke-width="4" stroke-linecap="round" fill="none"/>
        </g>
        <!-- Platinum Head -->
        <rect x="48" y="18" width="18" height="42" fill="#CBD5E1"/>
        <rect x="66" y="18" width="48" height="42" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1"/>
        <rect x="66" y="18" width="48" height="5" fill="#F59E0B"/>
        <rect x="74" y="33" width="34" height="9" fill="#0F172A"/>
        <rect x="76" y="35" width="14" height="5" fill="#38BDF8" class="m-visor-scan"/>
        <!-- Neck -->
        <rect x="66" y="60" width="30" height="5" fill="#94A3B8"/>
        <!-- Platinum Torso -->
        <rect x="49" y="65" width="18" height="45" fill="#CBD5E1"/>
        <rect x="67" y="65" width="46" height="45" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1"/>
        <polygon points="90,74 102,87 90,100 78,87" fill="#0EA5E9" class="m-core-pulse"/>
        <polygon points="90,80 96,87 90,94 84,87" fill="#FEF3C7"/>
        <g class="m-arm-l">
          <path d="M51 78 Q39 89 40 103" stroke="#E2E8F0" stroke-width="10" stroke-linecap="round" fill="none"/>
          <path d="M42 101 A8.5 8.5 0 1 0 33 110" stroke="#0284C7" stroke-width="4" stroke-linecap="round" fill="none"/>
        </g>
      </g>
    </svg>`,

    // 10: 101~ 예수님을 닮아가는 사람 (Faithful animated recreation of uploaded image_93d625.png)
    `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="예수님을 닮아가는 사람">
      <ellipse cx="84" cy="148" rx="38" ry="5.5" fill="#78716C" class="m-shadow"/>
      <!-- Subtle Warm Halo & Light Motes -->
      <circle cx="88" cy="52" r="44" fill="#FEF3C7" opacity="0.55" class="m-halo"/>
      <circle cx="34" cy="44" r="2.8" fill="#F59E0B" class="m-mote-1"/>
      <circle cx="132" cy="40" r="3" fill="#FBBF24" class="m-mote-2"/>
      <!-- Walking Legs & Sandals -->
      <g class="m-leg-l">
        <path d="M68 124 L59 135 L69 141 L77 130 Z" fill="#F6E7D4"/>
        <path d="M56 134 Q63 142 71 144 Q73 141 70 139 Q63 137 59 131 Z" fill="#4E3722"/>
      </g>
      <g class="m-leg-r">
        <rect x="97" y="128" width="16" height="12" fill="#F6E7D4"/>
        <path d="M97 139 Q107 141 116 138 Q117 142 113 143 Q104 145 97 143 Z" fill="#4E3722"/>
      </g>
      <!-- Character Body & Head -->
      <g class="m-bob">
        <!-- Left Hand & Sleeve -->
        <g class="m-arm-l">
          <path d="M50 112 Q45 117 51 120 Q57 121 59 116 Z" fill="#F6E7D4"/>
        </g>
        <!-- Right Hand & Sleeve (behind torso) -->
        <g class="m-arm-r">
          <path d="M111 84 L125 108 L116 116 L108 106 Z" fill="#DFDBE5"/>
          <path d="M123 106 Q128 111 124 116 Q119 117 117 113 Z" fill="#F6E7D4"/>
        </g>
        <!-- White Robe with Soft Lavender-Grey Side Fold -->
        <path d="M68 78 L112 78 L116 132 L64 132 L68 102 Z" fill="#FFFFFF"/>
        <path d="M74 96 L64 108 L59 128 L72 132 L76 112 Z" fill="#DFDBE5"/>
        <!-- Signature Curved Deep Red Sash -->
        <path d="M68 78 C72 106 90 122 117 131 L117 110 C98 104 86 92 80 78 Z" fill="#8B2D25"/>
        <!-- Wavy Dark Brown Hair (back + sides) -->
        <path d="M52 78
                 C44 76 42 69 47 64
                 C44 58 45 50 49 46
                 C47 36 53 26 65 21
                 C73 16 84 16 93 15
                 C108 15 118 27 121 44
                 C124 56 125 68 124 76
                 C123 82 112 83 109 79
                 L109 76
                 C96 81 79 81 66 80
                 C60 80 56 80 52 78 Z" fill="#523A24"/>
        <!-- Warm Cream Face -->
        <path d="M81 69 C88 64 98 63 108 65 L116 66 C116 56 115 47 113 42 C108 38 104 34 101 29 C97 36 91 40 86 46 C83 52 81 60 81 69 Z" fill="#F6E7D4"/>
        <!-- Cute Vertical Oval Eyes -->
        <ellipse cx="94" cy="57" rx="2.3" ry="4.1" fill="#14110F"/>
        <ellipse cx="107" cy="56" rx="2.3" ry="4.1" fill="#14110F"/>
        <!-- Beard Curve & Warm Red Smile -->
        <path d="M80 68 C89 63 102 62 116 66 L116 74 C104 80 88 80 78 76 Z" fill="#523A24"/>
        <path d="M93 70 Q100 76 108 70" stroke="#A62D24" stroke-width="3.2" stroke-linecap="round" fill="none"/>
      </g>
    </svg>`
  ];
  return svgs[Math.max(0, Math.min(svgs.length - 1, tierIdx))];
}

function getLockedMachineSvg(sizeClass = 'w-20 h-20') {
  return `<svg viewBox="0 0 160 160" class="m-svg ${sizeClass}" aria-label="미해금">
    <ellipse cx="80" cy="144" rx="34" ry="5" fill="#78716C" opacity="0.16"/>
    <rect x="38" y="30" width="20" height="96" fill="#A8A29E" opacity="0.55"/>
    <rect x="58" y="30" width="64" height="96" fill="#D6D3D1" opacity="0.65"/>
    <rect x="66" y="42" width="48" height="72" fill="#78716C" opacity="0.22"/>
    <text x="90" y="96" text-anchor="middle" font-size="52" font-weight="800" fill="#57534E" font-family="Inter, Noto Sans KR, sans-serif">?</text>
  </svg>`;
}

function updateMachineTabBadge() {
  if (!els.machineTabLevelBadge) return;
  const info = getMachineLevelInfo(state.machine?.totalXp || 0);
  els.machineTabLevelBadge.textContent = `Lv.${info.level}`;
}

function awardMachineXp(amount, mode, label) {
  const gained = Math.max(0, Math.round(amount || 0));
  if (gained <= 0) return;

  if (!state.machine) {
    state.machine = { totalXp: 0, xpByMode: { copy: 0, blank: 0, recite: 0, exam: 0, mission: 0 }, recentLogs: [] };
  }
  if (!state.machine.xpByMode) state.machine.xpByMode = { copy: 0, blank: 0, recite: 0, exam: 0, mission: 0 };
  if (!state.machine.recentLogs) state.machine.recentLogs = [];

  const prevLevel = getMachineLevelInfo(state.machine.totalXp).level;
  state.machine.totalXp += gained;
  state.machine.xpByMode[mode] = (state.machine.xpByMode[mode] || 0) + gained;

  const now = new Date();
  const dateStr = getLocalDateStr(now);
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  state.machine.recentLogs.unshift({
    id: 'xp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
    date: dateStr,
    time: timeStr,
    mode,
    label,
    xp: gained
  });
  if (state.machine.recentLogs.length > 30) {
    state.machine.recentLogs = state.machine.recentLogs.slice(0, 30);
  }

  persistActiveUserData();
  updateMachineTabBadge();

  const nextLevel = getMachineLevelInfo(state.machine.totalXp).level;
  if (nextLevel > prevLevel) {
    showToast(`🎉 레벨 업! 암송 머신 Lv.${nextLevel} 달성! (+${gained.toLocaleString()} XP)`);
  }
}

function renderMachineView() {
  const info = getMachineLevelInfo(state.machine?.totalXp || 0);
  const actualTier = getMachineTierInfo(info.level);
  if (state.previewTierIdx !== null && info.level < (MACHINE_TIERS[state.previewTierIdx]?.minLv || 999)) {
    state.previewTierIdx = null;
  }
  const isPreview = state.previewTierIdx !== null && state.previewTierIdx !== actualTier.idx;
  const displayTier = isPreview ? MACHINE_TIERS[state.previewTierIdx] : actualTier;
  const xpByMode = (state.machine && state.machine.xpByMode) || { copy: 0, blank: 0, recite: 0, exam: 0, mission: 0 };
  const logs = (state.machine && state.machine.recentLogs) || [];

  els.machineHeroCard.innerHTML = `
    <div class="flex flex-col md:flex-row md:items-center justify-between gap-6">
      <div class="flex flex-col sm:flex-row items-center gap-5">
        <!-- Animated Machine Stage -->
        <div class="relative w-40 h-40 sm:w-44 sm:h-44 bg-parchment-50 dark:bg-stone-950/80 border-2 border-stone-300 dark:border-stone-700 flex items-center justify-center shrink-0 p-2">
          <span class="absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[10px] font-extrabold ${isPreview ? 'bg-stone-800 text-amber-300' : 'bg-amber-700 text-white'}">
            ${isPreview ? '미리보기 · ' + escapeHtml(displayTier.range) : 'Lv.' + info.level}
          </span>
          ${getMachineArtworkSvg(displayTier.idx, 'w-32 h-32 sm:w-36 sm:h-36')}
        </div>

        <div class="space-y-2 text-center sm:text-left">
          <div class="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <h2 class="text-xl sm:text-2xl font-extrabold text-stone-900 dark:text-stone-50">${escapeHtml(displayTier.title)}</h2>
            <span class="px-2 py-0.5 text-xs font-bold ${isPreview ? 'bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300' : 'bg-amber-700 dark:bg-amber-600 text-white'}">
              ${isPreview ? escapeHtml(displayTier.range) : 'Lv.' + info.level + ' · 현재 등급'}
            </span>
          </div>
          <p class="text-xs sm:text-sm text-stone-500 dark:text-stone-400 max-w-md">${escapeHtml(displayTier.desc)}</p>
          ${isPreview ? `
            <div class="pt-1">
              <button id="resetMachinePreviewBtn" type="button"
                class="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 hover:opacity-90 transition">
                내 현재 머신(Lv.${info.level} ${escapeHtml(actualTier.title)})으로 돌아가기
              </button>
            </div>
          ` : ''}
        </div>
      </div>

      <div class="bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 px-4 py-3 shrink-0 text-center md:text-right">
        <div class="text-[11px] font-semibold text-stone-400 dark:text-stone-500">총 누적 경험치</div>
        <div class="text-xl sm:text-2xl font-extrabold text-amber-700 dark:text-amber-400 tabular-nums">${info.xp.toLocaleString()} XP</div>
        <div class="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">내 등급: ${escapeHtml(actualTier.title)} (Lv.${info.level})</div>
      </div>
    </div>

    <div class="space-y-2 pt-2 border-t border-stone-100 dark:border-stone-800">
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
        <span class="text-stone-700 dark:text-stone-300">현재 레벨 경험치: <strong>${info.inLevelXp.toLocaleString()} / 10,000 XP</strong> (${info.pct}%)</span>
        <span class="text-amber-700 dark:text-amber-400">다음 레벨(Lv.${info.level + 1})까지 ${info.remainingXp.toLocaleString()} XP</span>
      </div>
      <div class="w-full h-5 bg-stone-200 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 overflow-hidden">
        <div class="h-full bg-amber-600 dark:bg-amber-500 transition-all duration-300" style="width: ${info.pct}%"></div>
      </div>
    </div>
  `;

  const resetPreviewBtn = document.getElementById('resetMachinePreviewBtn');
  if (resetPreviewBtn) {
    resetPreviewBtn.addEventListener('click', () => {
      state.previewTierIdx = null;
      renderMachineView();
    });
  }

  if (els.machineGalleryGrid) {
    els.machineGalleryGrid.innerHTML = MACHINE_TIERS.map(t => {
      const isCurrent = t.idx === actualTier.idx;
      const isSelected = t.idx === displayTier.idx;
      const isUnlocked = info.level >= t.minLv;
      const borderCls = !isUnlocked
        ? 'border border-dashed border-stone-300 dark:border-stone-700 bg-stone-100/70 dark:bg-stone-900/60 opacity-80 cursor-not-allowed'
        : isSelected
          ? 'border-2 border-stone-900 dark:border-amber-400 bg-amber-50/70 dark:bg-amber-950/30 shadow-[2px_2px_0_0_rgba(28,25,23,0.18)]'
          : isCurrent
            ? 'border-2 border-amber-600 dark:border-amber-600 bg-amber-50/40 dark:bg-amber-950/20'
            : 'border border-stone-200 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-800/40 hover:border-stone-400 dark:hover:border-stone-600';
      return `
        <button type="button" data-tier-idx="${t.idx}" data-unlocked="${isUnlocked ? '1' : '0'}"
          class="machine-tier-card text-left p-3 transition flex flex-col items-center gap-2 ${borderCls}">
          <div class="w-full flex items-center justify-between gap-1">
            <span class="text-[10px] font-bold text-stone-500 dark:text-stone-400">${escapeHtml(t.range)}</span>
            ${isCurrent
              ? '<span class="px-1.5 py-0.5 text-[10px] font-bold bg-amber-700 text-white">현재</span>'
              : isUnlocked
                ? '<span class="px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">해금</span>'
                : '<span class="px-1.5 py-0.5 text-[10px] font-semibold bg-stone-200 dark:bg-stone-800 text-stone-500 dark:text-stone-400">미해금</span>'}
          </div>
          <div class="py-1 flex items-center justify-center">
            ${isUnlocked ? getMachineArtworkSvg(t.idx, 'w-20 h-20') : getLockedMachineSvg('w-20 h-20')}
          </div>
          <div class="text-xs font-bold ${isUnlocked ? 'text-stone-900 dark:text-stone-100' : 'text-stone-400 dark:text-stone-500'} text-center leading-snug">
            ${isUnlocked ? escapeHtml(t.title) : '미해금'}
          </div>
        </button>
      `;
    }).join('');

    els.machineGalleryGrid.querySelectorAll('.machine-tier-card').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.tierIdx);
        const unlocked = btn.dataset.unlocked === '1';
        if (!unlocked) {
          showToast(`Lv.${MACHINE_TIERS[idx].minLv}에 도달하면 해금됩니다.`);
          return;
        }
        state.previewTierIdx = idx === actualTier.idx ? null : idx;
        renderMachineView();
      });
    });
  }

  const modeCards = [
    { key: 'copy', name: '1. 따라쓰기', rule: '1절 정답 제출 = 100 XP', xp: xpByMode.copy || 0, tone: 'border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/50' },
    { key: 'blank', name: '2. 빈칸 채우기', rule: '1절 정답 제출 = 100 + 빈칸율 XP', xp: xpByMode.blank || 0, tone: 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30' },
    { key: 'recite', name: '3. 암송하기', rule: '1절 정답 제출 = 200 XP', xp: xpByMode.recite || 0, tone: 'border-purple-300 dark:border-purple-800 bg-purple-50/60 dark:bg-purple-950/30' },
    { key: 'exam', name: '4. 시험보기', rule: '완료시 구절 수 × 점수 × 2.5 XP (반올림)', xp: xpByMode.exam || 0, tone: 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30' },
    { key: 'mission', name: '일일미션 보너스', rule: '하루 시험 100점 3회 = +5,000 XP', xp: xpByMode.mission || 0, tone: 'border-sky-300 dark:border-sky-800 bg-sky-50/60 dark:bg-sky-950/30' }
  ];

  els.machineModeStatsGrid.innerHTML = modeCards.map(c => `
    <div class="border ${c.tone} p-3.5 space-y-1.5">
      <div class="text-xs font-bold text-stone-900 dark:text-stone-100">${c.name}</div>
      <div class="text-[11px] text-stone-500 dark:text-stone-400">${c.rule}</div>
      <div class="text-base font-extrabold text-amber-800 dark:text-amber-300 pt-1 tabular-nums">${c.xp.toLocaleString()} XP</div>
    </div>
  `).join('');

  if (logs.length === 0) {
    els.machineXpLogList.innerHTML = `
      <p class="text-xs text-stone-400 dark:text-stone-500 py-6 text-center border border-dashed border-stone-200 dark:border-stone-800">
        아직 획득한 경험치가 없습니다. 따라쓰기·빈칸 채우기·암송하기·시험보기를 진행해 보세요!
      </p>
    `;
  } else {
    const mLabel = { copy: '따라쓰기', blank: '빈칸 채우기', recite: '암송하기', exam: '시험보기', mission: '일일미션' };
    els.machineXpLogList.innerHTML = logs.map(item => `
      <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border border-stone-200/80 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-800/40 text-xs">
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-2 py-0.5 font-extrabold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 tabular-nums">+${item.xp.toLocaleString()} XP</span>
          <span class="font-semibold text-stone-700 dark:text-stone-300">${mLabel[item.mode] || item.mode}</span>
          <span class="text-stone-600 dark:text-stone-300">${escapeHtml(item.label)}</span>
        </div>
        <span class="text-[11px] text-stone-400 dark:text-stone-500">${escapeHtml(item.date)} ${escapeHtml(item.time)}</span>
      </div>
    `).join('');
  }
}

// =========================================================================
// 9.65. Daily Mission (일일미션: 하루 00:00~24:00 시험 100점 3회 -> +5,000 XP)
// =========================================================================
function ensureTodayDailyMission() {
  const today = getLocalDateStr();
  const prevCompleted = Array.isArray(state.dailyMission?.completedDays) ? state.dailyMission.completedDays : [];
  if (!state.dailyMission || state.dailyMission.date !== today) {
    state.dailyMission = {
      date: today,
      perfectExamCount: 0,
      perfectExams: [],
      rewardClaimed: false,
      completedDays: prevCompleted
    };
  }
  if (!Array.isArray(state.dailyMission.perfectExams)) state.dailyMission.perfectExams = [];
  if (!Array.isArray(state.dailyMission.completedDays)) state.dailyMission.completedDays = [];
  if (typeof state.dailyMission.perfectExamCount !== 'number') {
    state.dailyMission.perfectExamCount = state.dailyMission.perfectExams.length;
  }
  return state.dailyMission;
}

function updateMissionTabBadge() {
  if (!els.missionTabBadge) return;
  const dm = ensureTodayDailyMission();
  const count = Math.min(3, dm.perfectExamCount || 0);
  if (dm.rewardClaimed) {
    els.missionTabBadge.textContent = '완료';
    els.missionTabBadge.className = 'px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300 leading-none';
  } else {
    els.missionTabBadge.textContent = `${count}/3`;
    els.missionTabBadge.className = 'px-1.5 py-0.5 text-[10px] font-bold bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-200 leading-none';
  }
}

function recordPerfectExamForDailyMission(title, elapsedSeconds) {
  const dm = ensureTodayDailyMission();
  const now = new Date();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  dm.perfectExamCount = (dm.perfectExamCount || 0) + 1;
  dm.perfectExams.unshift({
    id: 'dm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
    time: timeStr,
    title: title || '성경 암송',
    elapsedSeconds: elapsedSeconds || 0
  });

  if (!dm.rewardClaimed && dm.perfectExamCount >= 3) {
    dm.rewardClaimed = true;
    if (!dm.completedDays.includes(dm.date)) {
      dm.completedDays.unshift(dm.date);
    }
    awardMachineXp(5000, 'mission', `일일미션 완료 (${dm.date} · 시험 100점 3회)`);
    showToast('🎯 일일미션 달성! 보너스 +5,000 XP가 추가되었습니다!');
  } else {
    persistActiveUserData();
    if (!dm.rewardClaimed) {
      showToast(`🎯 일일미션 진행: 오늘 시험 100점 (${dm.perfectExamCount}/3)`);
    }
  }
  updateMissionTabBadge();
}

function renderMissionView() {
  const dm = ensureTodayDailyMission();
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
  const diffMins = Math.max(0, Math.floor((midnight - now) / 60000));
  const remHours = Math.floor(diffMins / 60);
  const remMins = diffMins % 60;

  const count = dm.perfectExamCount || 0;
  const clampedCount = Math.min(3, count);
  const pct = Math.round((clampedCount / 3) * 100);
  const remainingNeeded = Math.max(0, 3 - clampedCount);

  const stepBoxes = [1, 2, 3].map(step => {
    const done = clampedCount >= step;
    return `
      <div class="border p-3 flex items-center justify-between ${done ? 'border-emerald-400 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/30' : 'border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/50'}">
        <span class="text-xs font-bold ${done ? 'text-emerald-800 dark:text-emerald-300' : 'text-stone-500 dark:text-stone-400'}">${step}회차 100점</span>
        <span class="text-xs font-extrabold ${done ? 'text-emerald-700 dark:text-emerald-300' : 'text-stone-400 dark:text-stone-500'}">${done ? '달성 ✓' : '대기'}</span>
      </div>
    `;
  }).join('');

  els.missionHeroCard.innerHTML = `
    <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
      <div class="space-y-1.5">
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-2 py-0.5 text-[11px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">오늘의 일일미션</span>
          <span class="text-xs text-stone-500 dark:text-stone-400">${escapeHtml(dm.date)} (00:00 ~ 24:00) · 초기화까지 ${remHours}시간 ${remMins}분 남음</span>
        </div>
        <h2 class="text-lg sm:text-xl font-extrabold text-stone-900 dark:text-stone-50">시험 100점 3번 맞기</h2>
        <p class="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
          오늘 하루 동안 성경 장 또는 암송 목록 중 아무거나 <strong>4. 시험보기</strong>에서 100점을 3회 달성하면 보너스 경험치가 즉시 지급됩니다.
        </p>
      </div>
      <div class="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 px-4 py-3 shrink-0 text-left sm:text-right">
        <div class="text-[11px] font-semibold text-amber-800 dark:text-amber-300">미션 완료 보상</div>
        <div class="text-xl font-extrabold text-amber-700 dark:text-amber-400 tabular-nums">+5,000 XP</div>
      </div>
    </div>

    <div class="space-y-2.5 pt-2 border-t border-stone-100 dark:border-stone-800">
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
        <span class="text-stone-700 dark:text-stone-300">오늘 진행도: <strong>${clampedCount} / 3회</strong> (${pct}%)</span>
        <span class="${dm.rewardClaimed ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-amber-700 dark:text-amber-400'}">
          ${dm.rewardClaimed ? '보상 +5,000 XP 지급 완료!' : `${remainingNeeded}회 남음`}
        </span>
      </div>
      <div class="w-full h-5 bg-stone-200 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 overflow-hidden">
        <div class="h-full ${dm.rewardClaimed ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-amber-600 dark:bg-amber-500'} transition-all duration-300" style="width: ${pct}%"></div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
        ${stepBoxes}
      </div>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3 p-3.5 border ${dm.rewardClaimed ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200' : 'bg-stone-50 dark:bg-stone-800/50 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'} text-xs sm:text-sm">
      <span>
        ${dm.rewardClaimed
          ? '🎉 오늘의 일일미션을 완료하여 5,000 XP를 획득했습니다. 내일 00:00에 새 미션이 시작됩니다.'
          : `오늘 시험보기에서 100점을 ${remainingNeeded}번 더 맞으면 +5,000 XP를 받습니다.`}
      </span>
      <button id="missionGoExamBtn" type="button"
        class="px-3.5 py-2 text-xs font-bold bg-amber-700 hover:bg-amber-800 text-white transition shrink-0">
        시험보기로 이동
      </button>
    </div>
  `;

  const goExamBtn = document.getElementById('missionGoExamBtn');
  if (goExamBtn) {
    goExamBtn.addEventListener('click', () => {
      state.mode = 'exam';
      renderAll();
    });
  }

  if (dm.perfectExams.length === 0) {
    els.missionTodayList.innerHTML = `
      <p class="text-xs text-stone-400 dark:text-stone-500 py-5 text-center border border-dashed border-stone-200 dark:border-stone-800">
        오늘 100점을 맞은 시험이 아직 없습니다.
      </p>
    `;
  } else {
    els.missionTodayList.innerHTML = dm.perfectExams.map((item, idx) => `
      <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 text-xs">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 font-extrabold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300">100점</span>
          <span class="font-semibold text-stone-800 dark:text-stone-200">${escapeHtml(item.title)}</span>
          <span class="text-stone-400 dark:text-stone-500">(${formatElapsedKorean(item.elapsedSeconds || 0)})</span>
        </div>
        <span class="text-[11px] text-stone-500 dark:text-stone-400">${escapeHtml(item.time)}</span>
      </div>
    `).join('');
  }

  const completedDays = dm.completedDays || [];
  if (completedDays.length === 0) {
    els.missionHistoryCard.innerHTML = `
      <p class="text-xs text-stone-400 dark:text-stone-500 py-4 text-center border border-dashed border-stone-200 dark:border-stone-800">
        아직 일일미션을 완료한 날이 없습니다.
      </p>
    `;
  } else {
    els.missionHistoryCard.innerHTML = `
      <div class="space-y-2.5">
        <div class="text-xs font-semibold text-stone-700 dark:text-stone-300">
          총 <strong class="text-amber-700 dark:text-amber-400">${completedDays.length}일</strong> 일일미션 완료 (누적 보너스 ${(completedDays.length * 5000).toLocaleString()} XP)
        </div>
        <div class="flex flex-wrap gap-1.5">
          ${completedDays.slice(0, 14).map(d => `<span class="px-2 py-1 text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300">${escapeHtml(d)}</span>`).join('')}
        </div>
      </div>
    `;
  }
}

// =========================================================================
// 9.7. Ranking (공부량: 전체/월, 연속 공부 일 수: 현재/전체) & Account Logic
// =========================================================================
function getLeaderboardEntries() {
  const rows = Array.isArray(state.cloudLeaderboard) ? [...state.cloudLeaderboard] : [];
  const entries = [];
  let meFound = false;

  rows.forEach(row => {
    if (row.is_dormant) return;
    const isMe = Boolean(state.currentUserId && row.user_id === state.currentUserId);
    if (isMe && state.isDormant) return;
    const xp = isMe ? (state.machine?.totalXp || 0) : (row.total_xp || 0);
    const info = getMachineLevelInfo(xp);
    const tier = getMachineTierInfo(info.level);
    if (isMe) meFound = true;
    entries.push({
      username: isMe ? (state.currentUser || row.username) : row.username,
      totalXp: xp,
      level: info.level,
      tierTitle: tier.title,
      isCurrentUser: isMe
    });
  });

  if (state.currentUserId && state.currentUser && !meFound && !state.isDormant) {
    const xp = state.machine?.totalXp || 0;
    const info = getMachineLevelInfo(xp);
    const tier = getMachineTierInfo(info.level);
    entries.push({
      username: state.currentUser,
      totalXp: xp,
      level: info.level,
      tierTitle: tier.title,
      isCurrentUser: true,
      outOfTop100: rows.length >= 100
    });
  }

  entries.sort((a, b) => b.level - a.level || b.totalXp - a.totalXp);
  return entries;
}

function renderRankingView() {
  const entries = getLeaderboardEntries();
  const myIdx = state.currentUser ? entries.findIndex(e => e.isCurrentUser) : -1;

  if (state.currentUser && myIdx >= 0) {
    const me = entries[myIdx];
    const rankLabel = me.outOfTop100 ? '100위 밖' : `${myIdx + 1}위`;
    els.myRankSummaryCard.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center gap-3">
          <div class="min-w-[3rem] h-12 px-2 bg-amber-700 text-white flex items-center justify-center font-bold text-sm sm:text-lg shadow-sm">
            ${rankLabel}
          </div>
          <div>
            <div class="flex items-center gap-2">
              <span class="font-bold text-base sm:text-lg text-stone-900 dark:text-stone-50">${escapeHtml(me.username)}</span>
              <span class="px-2 py-0.5 text-[11px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">${escapeHtml(me.tierTitle)}</span>
            </div>
            <p class="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              현재 <strong class="text-amber-800 dark:text-amber-300">Lv.${me.level}</strong> · 누적 <strong>${me.totalXp.toLocaleString()} XP</strong>
            </p>
          </div>
        </div>
      </div>
    `;
  } else if (state.currentUserId && state.currentUser && state.isDormant) {
    const myInfo = getMachineLevelInfo(state.machine?.totalXp || 0);
    const myTier = getMachineTierInfo(myInfo.level);
    els.myRankSummaryCard.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <span class="font-bold text-sm sm:text-base text-stone-900 dark:text-stone-100">${escapeHtml(state.currentUser)}</span>
            <span class="px-2 py-0.5 text-[11px] font-bold bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-200">휴면 계정</span>
          </div>
          <p class="text-xs text-stone-600 dark:text-stone-300 mt-1">관리자에 의해 휴면 계정으로 전환되어 랭킹에서 숨김 처리되었습니다. (현재 Lv.${myInfo.level} ${escapeHtml(myTier.title)} · ${myInfo.xp.toLocaleString()} XP)</p>
        </div>
      </div>
    `;
  } else {
    const guestInfo = getMachineLevelInfo(state.machine?.totalXp || 0);
    const guestTier = getMachineTierInfo(guestInfo.level);
    els.myRankSummaryCard.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p class="font-bold text-sm sm:text-base text-stone-900 dark:text-stone-100">현재 비회원(게스트) 상태로 학습 중입니다</p>
          <p class="text-xs text-stone-600 dark:text-stone-300 mt-0.5">계정을 생성해 로그인하면 랭킹에 내 레벨과 경험치가 등록됩니다. (게스트: Lv.${guestInfo.level} ${escapeHtml(guestTier.title)} · ${guestInfo.xp.toLocaleString()} XP)</p>
        </div>
        <button id="rankingLoginTriggerBtn" type="button"
          class="px-4 py-2 text-xs sm:text-sm font-semibold bg-amber-700 hover:bg-amber-800 text-white transition">
          로그인 / 계정 만들기
        </button>
      </div>
    `;
    const triggerBtn = document.getElementById('rankingLoginTriggerBtn');
    if (triggerBtn) triggerBtn.addEventListener('click', openAuthModal);
  }

  if (entries.length === 0) {
    els.rankingList.innerHTML = state.isLoadingLeaderboard
      ? '<div class="p-6 text-center text-sm text-stone-500 dark:text-stone-400 border border-stone-200 dark:border-stone-800">실시간 랭킹을 불러오는 중...</div>'
      : state.leaderboardError
        ? '<div class="p-6 text-center text-sm text-stone-500 dark:text-stone-400 border border-stone-200 dark:border-stone-800">랭킹을 불러오지 못했습니다. 네트워크 상태 또는 Supabase 테이블 설정을 확인해주세요.</div>'
        : '<div class="p-6 text-center text-sm text-stone-500 dark:text-stone-400 border border-stone-200 dark:border-stone-800">아직 등록된 회원이 없습니다. 계정을 만들어 첫 번째 랭킹에 도전해 보세요!</div>';
    return;
  }

  els.rankingList.innerHTML = entries.map((item, idx) => {
    const rank = idx + 1;
    const rankText = item.outOfTop100 ? '100+' : String(rank);
    const rankBadge = rank === 1
      ? '<span class="w-7 h-7 bg-amber-400 text-amber-950 font-bold text-xs flex items-center justify-center shrink-0">1</span>'
      : rank === 2
        ? '<span class="w-7 h-7 bg-stone-300 text-stone-800 font-bold text-xs flex items-center justify-center shrink-0">2</span>'
        : rank === 3
          ? '<span class="w-7 h-7 bg-amber-700/70 text-white font-bold text-xs flex items-center justify-center shrink-0">3</span>'
          : `<span class="w-7 h-7 bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400 font-bold text-xs flex items-center justify-center shrink-0">${rankText}</span>`;

    const rowHighlight = item.isCurrentUser
      ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700'
      : 'bg-stone-50/60 dark:bg-stone-800/40 border-stone-200/70 dark:border-stone-800';

    return `
      <div class="flex items-center justify-between gap-3 p-3.5 border ${rowHighlight}">
        <div class="flex items-center gap-3 min-w-0">
          ${rankBadge}
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <span class="font-bold text-sm text-stone-900 dark:text-stone-100 truncate">${escapeHtml(item.username)}</span>
              ${item.isCurrentUser ? '<span class="px-1.5 py-0.5 text-[10px] font-bold bg-amber-700 text-white">나</span>' : ''}
            </div>
            <span class="text-[11px] text-stone-500 dark:text-stone-400">${escapeHtml(item.tierTitle)}</span>
          </div>
        </div>
        <div class="text-right shrink-0 flex items-center gap-2.5">
          <span class="px-2 py-0.5 text-xs font-extrabold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">Lv.${item.level}</span>
          <span class="font-bold text-sm text-stone-800 dark:text-stone-200 tabular-nums">${item.totalXp.toLocaleString()} XP</span>
        </div>
      </div>
    `;
  }).join('');
}

function setAuthTab(mode) {
  state.authMode = mode;
  els.authErrorMsg.classList.add('hidden');
  if (mode === 'login') {
    els.authModalTitle.textContent = '계정 로그인';
    els.authTabLogin.className = 'py-2 rounded-lg text-xs sm:text-sm font-semibold bg-white dark:bg-stone-900 text-amber-800 dark:text-amber-300 shadow-sm transition';
    els.authTabSignup.className = 'py-2 rounded-lg text-xs sm:text-sm font-medium text-stone-500 dark:text-stone-400 transition';
    els.authPasswordConfirmWrap.classList.add('hidden');
    els.authPasswordConfirmInput.required = false;
    els.authSubmitBtn.textContent = '로그인';
  } else {
    els.authModalTitle.textContent = '새 계정 만들기';
    els.authTabSignup.className = 'py-2 rounded-lg text-xs sm:text-sm font-semibold bg-white dark:bg-stone-900 text-amber-800 dark:text-amber-300 shadow-sm transition';
    els.authTabLogin.className = 'py-2 rounded-lg text-xs sm:text-sm font-medium text-stone-500 dark:text-stone-400 transition';
    els.authPasswordConfirmWrap.classList.remove('hidden');
    els.authPasswordConfirmInput.required = true;
    els.authSubmitBtn.textContent = '계정 생성 및 시작';
  }
}

function openAuthModal() {
  if (state.currentUserId && state.currentUser) {
    const mKey = getCurrentMonthStr();
    const allCnt = state.stats.totalSubmitted || 0;
    const mCnt = (state.stats.monthlySubmitted && state.stats.monthlySubmitted[mKey]) || 0;
    const lvInfo = getMachineLevelInfo(state.machine?.totalXp || 0);
    els.authModalTitle.textContent = '내 계정 정보';
    els.authLoggedOutView.classList.add('hidden');
    els.authLoggedInView.classList.remove('hidden');
    els.profileUsername.textContent = state.currentUser;
    els.profileTotalBadge.textContent = `Lv.${lvInfo.level} · ${(state.machine?.totalXp || 0).toLocaleString()} XP`;
    els.profileAllCount.textContent = `${allCnt}절`;
    els.profileMonthCount.textContent = `${mCnt}절`;
    updateSyncStatusUI();
    const cpForm = document.getElementById('changePwForm');
    const daForm = document.getElementById('deleteAccForm');
    if (cpForm) { cpForm.classList.add('hidden'); cpForm.reset(); }
    if (daForm) { daForm.classList.add('hidden'); daForm.reset(); }
    const cpErr = document.getElementById('changePwErrorMsg');
    const daErr = document.getElementById('deleteAccErrorMsg');
    if (cpErr) cpErr.classList.add('hidden');
    if (daErr) daErr.classList.add('hidden');
  } else {
    els.authLoggedOutView.classList.remove('hidden');
    els.authLoggedInView.classList.add('hidden');
    setAuthTab(state.authMode);
  }
  els.authModal.classList.remove('hidden');
  els.authModal.classList.add('flex');
  if (window.lucide) window.lucide.createIcons();
}

// =========================================================================
// 10. Custom Lists Modal (with 성경, 장, 절 rows)
// =========================================================================
function populateBookSuggestions() {
  els.bibleBookSuggestions.innerHTML = BIBLE_BOOKS
    .map(b => `<option value="${escapeHtml(b.ko)}">${escapeHtml(b.ko)} (${escapeHtml(b.abbr)})</option>`)
    .join('');
}

function createCustomVerseRow(initial = { book: '', chapter: '', verseNum: '', text: '' }) {
  const row = document.createElement('div');
  row.className = 'custom-verse-row bg-white dark:bg-stone-900 p-3 rounded-xl border border-stone-200 dark:border-stone-700 space-y-2';
  row.innerHTML = `
    <div class="grid grid-cols-12 gap-2 items-center">
      <div class="col-span-5 sm:col-span-5">
        <input type="text" list="bibleBookSuggestions" class="row-book w-full rounded-lg border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 px-2.5 py-1.5 text-xs sm:text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-600/40"
          placeholder="성경 (예: 야고보서)" value="${escapeHtml(initial.book)}" required />
      </div>
      <div class="col-span-3 sm:col-span-3">
        <input type="text" inputmode="numeric" class="row-chapter w-full rounded-lg border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 px-2.5 py-1.5 text-xs sm:text-sm text-center text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-600/40"
          placeholder="장" value="${escapeHtml(initial.chapter)}" required />
      </div>
      <div class="col-span-3 sm:col-span-3">
        <input type="text" class="row-verse w-full rounded-lg border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 px-2.5 py-1.5 text-xs sm:text-sm text-center text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-600/40"
          placeholder="절" value="${escapeHtml(initial.verseNum)}" required />
      </div>
      <div class="col-span-1 flex justify-end">
        <button type="button" class="remove-row-btn p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition" title="행 삭제">
          ✕
        </button>
      </div>
    </div>
    <div>
      <textarea rows="2" class="row-text w-full rounded-lg border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 px-3 py-2 text-xs sm:text-sm font-scripture text-stone-900 dark:text-stone-100 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-amber-600/40"
        placeholder="개역한글 말씀 본문을 입력하세요" required>${escapeHtml(initial.text)}</textarea>
    </div>
  `;
  row.querySelector('.remove-row-btn').addEventListener('click', () => {
    if (els.customVerseRows.children.length > 1) {
      row.remove();
    } else {
      showToast('최소 1개 이상의 구절이 필요합니다.');
    }
  });
  els.customVerseRows.appendChild(row);
}

function openCustomModalWithCategory(cat) {
  if (cat && cat !== CATEGORY_CHAPTER && !RESERVED_BUILTIN_CATEGORIES.includes(cat)) {
    els.customCategoryInput.value = cat;
  } else {
    els.customCategoryInput.value = '';
  }
  if (els.customVerseRows.children.length === 0) {
    createCustomVerseRow();
  }
  renderCustomListManager();
  els.customModal.classList.remove('hidden');
  els.customModal.classList.add('flex');
  if (window.lucide) window.lucide.createIcons();
}

function renderCustomListManager() {
  if (state.customChapters.length === 0) {
    els.customListContainer.innerHTML = `
      <p class="text-xs text-stone-400 dark:text-stone-500 py-4 text-center border border-dashed border-stone-200 dark:border-stone-800 rounded-xl">
        아직 추가된 사용자 목록이 없습니다. 위 양식에서 성구 암송·참빛 암송·사무엘학교 암송 목록을 등록해보세요.
      </p>
    `;
    return;
  }

  els.customListContainer.innerHTML = state.customChapters.map(ch => `
    <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700/70">
      <div class="min-w-0">
        <span class="text-[11px] font-semibold text-amber-700 dark:text-amber-400">${escapeHtml(ch.category)}</span>
        <p class="text-sm font-bold text-stone-800 dark:text-stone-100 truncate">${escapeHtml(ch.title)} (${ch.verses.length}구절)</p>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" data-use-custom="${escapeHtml(ch.id)}"
          class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-700/10 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300 hover:bg-amber-700/20 transition">
          암송하기
        </button>
        <button type="button" data-del-custom="${escapeHtml(ch.id)}"
          class="px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition">
          삭제
        </button>
      </div>
    </div>
  `).join('');

  els.customListContainer.querySelectorAll('[data-use-custom]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.useCustom;
      const target = state.customChapters.find(c => c.id === id);
      if (target) {
        state.selectedCategory = target.category;
        state.selectedChapterId = target.id;
        state.verseIndex = 0;
        if (state.mode === 'blank') generateBlankIndices();
        els.customModal.classList.add('hidden');
        els.customModal.classList.remove('flex');
        renderAll();
      }
    });
  });

  els.customListContainer.querySelectorAll('[data-del-custom]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delCustom;
      state.customChapters = state.customChapters.filter(c => c.id !== id);
      persistActiveUserData();
      renderCustomListManager();
      renderAll();
      showToast('목록이 삭제되었습니다.');
    });
  });
}

// =========================================================================
// 11. Event Listeners
// =========================================================================
[els.wnCategoryFilter, els.wnBookFilter, els.wnChapterFilter, els.wnModeFilter, els.wnDateFilter].forEach(sel => {
  sel.addEventListener('change', () => renderWrongNotesView());
});

els.selectAllWrongNotesChk.addEventListener('change', () => {
  const filtered = getFilteredWrongNotes();
  if (els.selectAllWrongNotesChk.checked) {
    filtered.forEach(n => state.selectedWrongNoteIds.add(n.id));
  } else {
    filtered.forEach(n => state.selectedWrongNoteIds.delete(n.id));
  }
  renderWrongNotesView();
});

els.deleteSelectedWrongNotesBtn.addEventListener('click', () => {
  const filtered = getFilteredWrongNotes();
  const toDelete = new Set(filtered.filter(n => state.selectedWrongNoteIds.has(n.id)).map(n => n.id));
  if (toDelete.size === 0) return;
  state.wrongNotes = state.wrongNotes.filter(n => !toDelete.has(n.id));
  toDelete.forEach(id => state.selectedWrongNoteIds.delete(id));
  persistActiveUserData();
  updateWrongNoteBadge();
  renderWrongNotesView();
  showToast(`${toDelete.size}건의 오답 기록이 삭제되었습니다.`);
});

els.deleteFilteredWrongNotesBtn.addEventListener('click', () => {
  const filteredIds = new Set(getFilteredWrongNotes().map(n => n.id));
  if (filteredIds.size === 0) return;
  state.wrongNotes = state.wrongNotes.filter(n => !filteredIds.has(n.id));
  filteredIds.forEach(id => state.selectedWrongNoteIds.delete(id));
  persistActiveUserData();
  updateWrongNoteBadge();
  renderWrongNotesView();
  showToast(`${filteredIds.size}건의 오답 기록이 삭제되었습니다.`);
});

[els.slCategoryFilter, els.slModeFilter, els.slResultFilter, els.slDateFilter].forEach(sel => {
  sel.addEventListener('change', () => renderStudyLogsView());
});

els.selectAllStudyLogsChk.addEventListener('change', () => {
  const filtered = getFilteredStudyLogs();
  if (els.selectAllStudyLogsChk.checked) {
    filtered.forEach(l => state.selectedStudyLogIds.add(l.id));
  } else {
    filtered.forEach(l => state.selectedStudyLogIds.delete(l.id));
  }
  renderStudyLogsView();
});

els.examResetBtn.addEventListener('click', () => {
  const ch = getCurrentChapter();
  if (ch.isLoaded) renderExamView(ch, true);
});

els.examClearBtn.addEventListener('click', () => {
  els.examVersesContainer.querySelectorAll('textarea, input[type="text"]').forEach(el => {
    if (!el.disabled) el.value = '';
  });
  showToast('모든 입력칸을 비웠습니다.');
});

els.examSubmitBtn.addEventListener('click', handleExamSubmit);

[els.elCategoryFilter, els.elDateFilter].forEach(sel => {
  sel.addEventListener('change', () => renderExamLogsView());
});

[els.elScoreMinInput, els.elScoreMaxInput].forEach(inp => {
  inp.addEventListener('input', () => renderExamLogsView());
  inp.addEventListener('change', () => renderExamLogsView());
});

els.selectAllExamLogsChk.addEventListener('change', () => {
  const filtered = getFilteredExamLogs();
  if (els.selectAllExamLogsChk.checked) {
    filtered.forEach(l => state.selectedExamLogIds.add(l.id));
  } else {
    filtered.forEach(l => state.selectedExamLogIds.delete(l.id));
  }
  renderExamLogsView();
});

els.deleteSelectedExamLogsBtn.addEventListener('click', () => {
  const filtered = getFilteredExamLogs();
  const toDelete = new Set(filtered.filter(l => state.selectedExamLogIds.has(l.id)).map(l => l.id));
  if (toDelete.size === 0) return;
  state.examLogs = state.examLogs.filter(l => !toDelete.has(l.id));
  toDelete.forEach(id => state.selectedExamLogIds.delete(id));
  persistActiveUserData();
  renderExamLogsView();
  showToast(`${toDelete.size}건의 시험 기록이 삭제되었습니다.`);
});

els.deleteSelectedStudyLogsBtn.addEventListener('click', () => {
  const filtered = getFilteredStudyLogs();
  const toDelete = new Set(filtered.filter(l => state.selectedStudyLogIds.has(l.id)).map(l => l.id));
  if (toDelete.size === 0) return;
  state.studyLogs = state.studyLogs.filter(l => !toDelete.has(l.id));
  toDelete.forEach(id => state.selectedStudyLogIds.delete(id));
  persistActiveUserData();
  renderStudyLogsView();
  showToast(`${toDelete.size}건의 공부 기록이 삭제되었습니다.`);
});

els.openAuthModalBtn.addEventListener('click', openAuthModal);
els.closeAuthModalBtn.addEventListener('click', () => {
  els.authModal.classList.add('hidden');
  els.authModal.classList.remove('flex');
});
els.authModal.addEventListener('click', (e) => {
  if (e.target === els.authModal) {
    els.authModal.classList.add('hidden');
    els.authModal.classList.remove('flex');
  }
});

els.authTabLogin.addEventListener('click', () => setAuthTab('login'));
els.authTabSignup.addEventListener('click', () => setAuthTab('signup'));

els.authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!supabaseClient) {
    els.authErrorMsg.textContent = '클라우드 서버에 연결할 수 없습니다. 인터넷 연결을 확인해주세요.';
    els.authErrorMsg.classList.remove('hidden');
    return;
  }

  const username = els.authUsernameInput.value.trim();
  const password = els.authPasswordInput.value;
  const passwordConfirm = els.authPasswordConfirmInput.value;

  els.authErrorMsg.classList.add('hidden');

  if (!username || !password) {
    els.authErrorMsg.textContent = '아이디와 비밀번호를 입력해주세요.';
    els.authErrorMsg.classList.remove('hidden');
    return;
  }
  if (username.length < 2 || username.length > 20) {
    els.authErrorMsg.textContent = '아이디는 2~20자 사이로 입력해주세요.';
    els.authErrorMsg.classList.remove('hidden');
    return;
  }
  if (password.length < 6) {
    els.authErrorMsg.textContent = '비밀번호는 6자 이상 입력해주세요.';
    els.authErrorMsg.classList.remove('hidden');
    return;
  }

  const isolatedEmail = usernameToIsolatedEmail(username);
  const prevBtnText = els.authSubmitBtn.textContent;
  els.authSubmitBtn.disabled = true;
  els.authSubmitBtn.textContent = state.authMode === 'signup' ? '계정 생성 중...' : '로그인 중...';

  try {
    if (state.authMode === 'signup') {
      if (password !== passwordConfirm) {
        els.authErrorMsg.textContent = '비밀번호가 일치하지 않습니다. 다시 확인해주세요.';
        els.authErrorMsg.classList.remove('hidden');
        els.authPasswordConfirmInput.focus();
        return;
      }

      // 중복 아이디 사전 확인
      const { data: existingProf } = await supabaseClient
        .from('bible_mem_profiles')
        .select('user_id')
        .eq('username', username)
        .maybeSingle();

      if (existingProf) {
        els.authErrorMsg.textContent = '이미 존재하는 아이디입니다. 다른 아이디를 사용해주세요.';
        els.authErrorMsg.classList.remove('hidden');
        return;
      }

      const { data, error } = await supabaseClient.auth.signUp({
        email: isolatedEmail,
        password,
        options: {
          data: { app: 'bible_mem', username }
        }
      });

      if (error) {
        if (/already registered/i.test(error.message)) {
          els.authErrorMsg.textContent = '이미 가입된 아이디입니다. 로그인 탭에서 로그인해주세요.';
        } else {
          els.authErrorMsg.textContent = '회원가입 오류: ' + error.message;
        }
        els.authErrorMsg.classList.remove('hidden');
        return;
      }

      const user = data?.user;
      if (!user) {
        els.authErrorMsg.textContent = '계정 생성에 실패했습니다. 잠시 후 다시 시도해주세요.';
        els.authErrorMsg.classList.remove('hidden');
        return;
      }

      state.currentUserId = user.id;
      state.currentUser = username;
      applyUserDataToState(getEmptyUserData());
      safeSetStorage(STORAGE_KEYS.USER_DATA_PREFIX + user.id, snapshotCurrentUserData());
      await pushCloudUserDataNow();
      fetchCloudLeaderboard(true);

      els.authForm.reset();
      els.authModal.classList.add('hidden');
      els.authModal.classList.remove('flex');
      renderAll();
      showToast(`${username}님, 계정이 생성되어 로그인되었습니다!`);
    } else {
      const { data, error } = await supabaseClient.auth.signInWithPassword({
        email: isolatedEmail,
        password
      });

      if (error || !data?.user) {
        els.authErrorMsg.textContent = '아이디 또는 비밀번호가 일치하지 않습니다.';
        els.authErrorMsg.classList.remove('hidden');
        return;
      }

      state.currentUserId = data.user.id;
      state.currentUser = data.user.user_metadata?.username || username;
      loadActiveUserData();
      await fetchCloudUserData(data.user.id, state.currentUser);
      fetchCloudLeaderboard(true);

      els.authForm.reset();
      els.authModal.classList.add('hidden');
      els.authModal.classList.remove('flex');
      renderAll();
      showToast(`${state.currentUser}님, 환영합니다!`);
    }
  } catch (err) {
    els.authErrorMsg.textContent = '서버 통신 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.';
    els.authErrorMsg.classList.remove('hidden');
  } finally {
    els.authSubmitBtn.disabled = false;
    els.authSubmitBtn.textContent = prevBtnText;
  }
});

const manualSyncBtn = document.getElementById('manualSyncBtn');
if (manualSyncBtn) {
  manualSyncBtn.addEventListener('click', async () => {
    const ok = await pushCloudUserDataNow();
    if (ok) {
      fetchCloudLeaderboard(true);
      showToast('클라우드에 최신 데이터를 동기화했습니다.');
    } else {
      showToast('동기화에 실패했습니다. 네트워크 상태를 확인해주세요.');
    }
  });
}

const toggleChangePwBtn = document.getElementById('toggleChangePwBtn');
const changePwForm = document.getElementById('changePwForm');
const currentPwInput = document.getElementById('currentPwInput');
const newPwInput = document.getElementById('newPwInput');
const newPwConfirmInput = document.getElementById('newPwConfirmInput');
const changePwErrorMsg = document.getElementById('changePwErrorMsg');
const changePwSubmitBtn = document.getElementById('changePwSubmitBtn');

const toggleDeleteAccBtn = document.getElementById('toggleDeleteAccBtn');
const deleteAccForm = document.getElementById('deleteAccForm');
const deleteAccPwInput = document.getElementById('deleteAccPwInput');
const deleteAccConfirmInput = document.getElementById('deleteAccConfirmInput');
const deleteAccErrorMsg = document.getElementById('deleteAccErrorMsg');
const deleteAccSubmitBtn = document.getElementById('deleteAccSubmitBtn');

if (toggleChangePwBtn && changePwForm) {
  toggleChangePwBtn.addEventListener('click', () => {
    const opening = changePwForm.classList.contains('hidden');
    changePwForm.classList.toggle('hidden');
    if (opening && deleteAccForm) deleteAccForm.classList.add('hidden');
    if (changePwErrorMsg) changePwErrorMsg.classList.add('hidden');
    if (opening && currentPwInput) currentPwInput.focus();
  });
}

if (toggleDeleteAccBtn && deleteAccForm) {
  toggleDeleteAccBtn.addEventListener('click', () => {
    const opening = deleteAccForm.classList.contains('hidden');
    deleteAccForm.classList.toggle('hidden');
    if (opening && changePwForm) changePwForm.classList.add('hidden');
    if (deleteAccErrorMsg) deleteAccErrorMsg.classList.add('hidden');
    if (opening && deleteAccPwInput) deleteAccPwInput.focus();
  });
}

if (changePwForm) {
  changePwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabaseClient || !state.currentUser) return;
    changePwErrorMsg.classList.add('hidden');

    const curPw = currentPwInput.value;
    const nextPw = newPwInput.value;
    const nextPwConfirm = newPwConfirmInput.value;

    if (nextPw.length < 6) {
      changePwErrorMsg.textContent = '새 비밀번호는 6자 이상 입력해주세요.';
      changePwErrorMsg.classList.remove('hidden');
      return;
    }
    if (nextPw !== nextPwConfirm) {
      changePwErrorMsg.textContent = '새 비밀번호가 일치하지 않습니다.';
      changePwErrorMsg.classList.remove('hidden');
      return;
    }
    if (curPw === nextPw) {
      changePwErrorMsg.textContent = '현재 비밀번호와 다른 새 비밀번호를 입력해주세요.';
      changePwErrorMsg.classList.remove('hidden');
      return;
    }

    const prevText = changePwSubmitBtn.textContent;
    changePwSubmitBtn.disabled = true;
    changePwSubmitBtn.textContent = '변경 중...';
    try {
      // 현재 비밀번호 본인 확인
      const { data: sessData } = await supabaseClient.auth.getSession();
      const verifyEmail = sessData?.session?.user?.email || usernameToIsolatedEmail(state.currentUser);
      const { error: verifyErr } = await supabaseClient.auth.signInWithPassword({
        email: verifyEmail,
        password: curPw
      });
      if (verifyErr) {
        changePwErrorMsg.textContent = '현재 비밀번호가 일치하지 않습니다.';
        changePwErrorMsg.classList.remove('hidden');
        return;
      }

      const { error: updateErr } = await supabaseClient.auth.updateUser({ password: nextPw });
      if (updateErr) {
        changePwErrorMsg.textContent = '비밀번호 변경 실패: ' + updateErr.message;
        changePwErrorMsg.classList.remove('hidden');
        return;
      }

      changePwForm.reset();
      changePwForm.classList.add('hidden');
      showToast('비밀번호가 성공적으로 변경되었습니다.');
    } catch (err) {
      changePwErrorMsg.textContent = '서버 통신 중 오류가 발생했습니다.';
      changePwErrorMsg.classList.remove('hidden');
    } finally {
      changePwSubmitBtn.disabled = false;
      changePwSubmitBtn.textContent = prevText;
    }
  });
}

if (deleteAccForm) {
  deleteAccForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabaseClient || !state.currentUser || !state.currentUserId) return;
    deleteAccErrorMsg.classList.add('hidden');

    const curPw = deleteAccPwInput.value;
    const confirmWord = deleteAccConfirmInput.value.trim();

    if (confirmWord !== '탈퇴') {
      deleteAccErrorMsg.textContent = "확인을 위해 '탈퇴'를 정확히 입력해주세요.";
      deleteAccErrorMsg.classList.remove('hidden');
      return;
    }

    const prevText = deleteAccSubmitBtn.textContent;
    deleteAccSubmitBtn.disabled = true;
    deleteAccSubmitBtn.textContent = '계정 삭제 중...';
    try {
      // 현재 비밀번호 본인 확인
      const { data: sessData } = await supabaseClient.auth.getSession();
      const verifyEmail = sessData?.session?.user?.email || usernameToIsolatedEmail(state.currentUser);
      const { error: verifyErr } = await supabaseClient.auth.signInWithPassword({
        email: verifyEmail,
        password: curPw
      });
      if (verifyErr) {
        deleteAccErrorMsg.textContent = '현재 비밀번호가 일치하지 않습니다.';
        deleteAccErrorMsg.classList.remove('hidden');
        return;
      }

      // Supabase SECURITY DEFINER RPC로 본인 계정·데이터·auth.users 일괄 삭제
      const { error: rpcErr } = await supabaseClient.rpc('delete_my_bible_mem_account');
      if (rpcErr) {
        deleteAccErrorMsg.textContent = '탈퇴 처리에 실패했습니다. Supabase 탈퇴 함수(SQL)가 등록되어 있는지 확인해주세요.';
        deleteAccErrorMsg.classList.remove('hidden');
        return;
      }

      const deletedUserId = state.currentUserId;
      if (cloudSyncTimer) {
        clearTimeout(cloudSyncTimer);
        cloudSyncTimer = null;
      }
      pendingCloudSync = false;
      try { localStorage.removeItem(STORAGE_KEYS.USER_DATA_PREFIX + deletedUserId); } catch (e) {}
      try { await supabaseClient.auth.signOut({ scope: 'local' }); } catch (e) {}

      state.currentUser = null;
      state.currentUserId = null;
      state.isDormant = false;
      state.syncStatus = 'idle';
      deleteAccForm.reset();
      deleteAccForm.classList.add('hidden');
      loadActiveUserData();
      fetchCloudLeaderboard(true);
      els.authModal.classList.add('hidden');
      els.authModal.classList.remove('flex');
      renderAll();
      showToast('회원 탈퇴가 완료되었습니다.');
    } catch (err) {
      deleteAccErrorMsg.textContent = '서버 통신 중 오류가 발생했습니다.';
      deleteAccErrorMsg.classList.remove('hidden');
    } finally {
      deleteAccSubmitBtn.disabled = false;
      deleteAccSubmitBtn.textContent = prevText;
    }
  });
}

// =========================================================================
// Admin Page (임한섭 전용: 전체 회원 조회 & 강제 탈퇴)
// =========================================================================
const openAdminModalBtn = document.getElementById('openAdminModalBtn');
const adminModal = document.getElementById('adminModal');
const closeAdminModalBtn = document.getElementById('closeAdminModalBtn');
const adminTotalUsers = document.getElementById('adminTotalUsers');
const adminTotalSubmitted = document.getElementById('adminTotalSubmitted');
const adminMaxLevel = document.getElementById('adminMaxLevel');
const adminSearchInput = document.getElementById('adminSearchInput');
const adminRefreshBtn = document.getElementById('adminRefreshBtn');
const adminMemberList = document.getElementById('adminMemberList');

let adminMembersCache = [];

function formatAdminDate(isoStr, withTime = false) {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '-';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  if (!withTime) return `${yyyy}-${mm}-${dd}`;
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

function renderAdminMemberList() {
  if (!adminMemberList) return;
  const q = (adminSearchInput?.value || '').trim().toLowerCase();
  const filtered = q
    ? adminMembersCache.filter(m => (m.username || '').toLowerCase().includes(q))
    : adminMembersCache;

  const totalUsers = adminMembersCache.length;
  const dormantUsers = adminMembersCache.filter(m => Boolean(m.is_dormant)).length;
  const totalSub = adminMembersCache.reduce((acc, m) => acc + (m.total_submitted || 0), 0);
  const maxLv = adminMembersCache.reduce((acc, m) => Math.max(acc, m.level || 1), 1);

  if (adminTotalUsers) adminTotalUsers.textContent = dormantUsers > 0 ? `${totalUsers.toLocaleString()}명 (휴면 ${dormantUsers})` : `${totalUsers.toLocaleString()}명`;
  if (adminTotalSubmitted) adminTotalSubmitted.textContent = `${totalSub.toLocaleString()}절`;
  if (adminMaxLevel) adminMaxLevel.textContent = `Lv.${maxLv}`;

  if (filtered.length === 0) {
    adminMemberList.innerHTML = '<div class="p-6 text-center text-sm text-stone-500 dark:text-stone-400 border border-stone-200 dark:border-stone-800">표시할 회원이 없습니다.</div>';
    return;
  }

  adminMemberList.innerHTML = filtered.map((m, idx) => {
    const isSelfAdmin = m.user_id === state.currentUserId || m.username === ADMIN_USERNAME;
    const isDormant = Boolean(m.is_dormant);
    const lvInfo = getMachineLevelInfo(m.total_xp || 0);
    const tier = getMachineTierInfo(lvInfo.level);
    const rowTone = isDormant
      ? 'border-stone-200 dark:border-stone-800 bg-stone-100/80 dark:bg-stone-900/80 opacity-75'
      : 'border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-800/40';
    return `
      <div class="flex flex-wrap items-center justify-between gap-3 p-3.5 border ${rowTone}">
        <div class="min-w-0 space-y-1">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-xs font-bold text-stone-400 w-5">${idx + 1}</span>
            <span class="font-bold text-sm text-stone-900 dark:text-stone-50">${escapeHtml(m.username || '(이름없음)')}</span>
            ${isSelfAdmin ? '<span class="px-1.5 py-0.5 text-[10px] font-bold bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900">관리자</span>' : ''}
            ${isDormant ? '<span class="px-1.5 py-0.5 text-[10px] font-bold bg-stone-600 text-white">휴면 (랭킹 숨김)</span>' : ''}
            <span class="px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">Lv.${lvInfo.level} ${escapeHtml(tier.title)}</span>
          </div>
          <div class="text-[11px] text-stone-500 dark:text-stone-400 pl-7 flex flex-wrap gap-x-3 gap-y-0.5">
            <span>경험치 <strong>${(m.total_xp || 0).toLocaleString()} XP</strong></span>
            <span>제출 <strong>${(m.total_submitted || 0).toLocaleString()}절</strong></span>
            <span>가입 ${formatAdminDate(m.created_at, false)}</span>
            <span>최근 ${formatAdminDate(m.updated_at, true)}</span>
          </div>
        </div>
        <div class="shrink-0 flex flex-wrap items-center gap-1.5">
          ${isSelfAdmin
            ? '<span class="text-[11px] text-stone-400 px-2">본인 계정</span>'
            : `<button type="button" data-admin-dormant-uid="${escapeHtml(m.user_id)}" data-admin-dormant-name="${escapeHtml(m.username || '')}" data-admin-dormant-next="${isDormant ? 'false' : 'true'}"
                 class="px-2.5 py-1.5 text-xs font-semibold border ${isDormant ? 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white' : 'border-stone-300 dark:border-stone-600 text-stone-700 dark:text-stone-200 hover:bg-stone-700 hover:text-white'} transition">
                 ${isDormant ? '휴면 해제' : '휴면 전환'}
               </button>
               <button type="button" data-admin-resetpw-uid="${escapeHtml(m.user_id)}" data-admin-resetpw-name="${escapeHtml(m.username || '')}"
                 class="px-2.5 py-1.5 text-xs font-semibold border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-700 hover:text-white transition">
                 비번 재설정
               </button>
               <button type="button" data-admin-delete-uid="${escapeHtml(m.user_id)}" data-admin-delete-name="${escapeHtml(m.username || '')}"
                 class="px-2.5 py-1.5 text-xs font-semibold border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-600 hover:text-white transition">
                 강제 탈퇴
               </button>`
          }
        </div>
      </div>
    `;
  }).join('');
}

async function fetchAdminMembers() {
  if (!supabaseClient || !isAdminUser()) return;
  if (adminMemberList) {
    adminMemberList.innerHTML = '<div class="p-6 text-center text-sm text-stone-500 dark:text-stone-400 border border-stone-200 dark:border-stone-800">회원 목록을 불러오는 중...</div>';
  }
  try {
    const { data, error } = await supabaseClient
      .from('bible_mem_profiles')
      .select('user_id, username, total_xp, level, total_submitted, is_dormant, created_at, updated_at')
      .order('created_at', { ascending: false });
    if (error) throw error;
    adminMembersCache = Array.isArray(data) ? data : [];
    renderAdminMemberList();
  } catch (err) {
    if (adminMemberList) {
      adminMemberList.innerHTML = '<div class="p-6 text-center text-sm text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900">회원 목록을 불러오지 못했습니다.</div>';
    }
  }
}

if (openAdminModalBtn && adminModal) {
  openAdminModalBtn.addEventListener('click', () => {
    if (!isAdminUser()) return;
    adminModal.classList.remove('hidden');
    adminModal.classList.add('flex');
    if (adminSearchInput) adminSearchInput.value = '';
    fetchAdminMembers();
    if (window.lucide) window.lucide.createIcons();
  });
}

if (closeAdminModalBtn && adminModal) {
  closeAdminModalBtn.addEventListener('click', () => {
    adminModal.classList.add('hidden');
    adminModal.classList.remove('flex');
  });
  adminModal.addEventListener('click', (e) => {
    if (e.target === adminModal) {
      adminModal.classList.add('hidden');
      adminModal.classList.remove('flex');
    }
  });
}

if (adminSearchInput) {
  adminSearchInput.addEventListener('input', renderAdminMemberList);
}
if (adminRefreshBtn) {
  adminRefreshBtn.addEventListener('click', fetchAdminMembers);
}

if (adminMemberList) {
  adminMemberList.addEventListener('click', async (e) => {
    if (!supabaseClient || !isAdminUser()) return;

    // 1) 휴면 전환 / 휴면 해제
    const dormantBtn = e.target.closest('button[data-admin-dormant-uid]');
    if (dormantBtn) {
      const targetUid = dormantBtn.getAttribute('data-admin-dormant-uid');
      const targetName = dormantBtn.getAttribute('data-admin-dormant-name');
      const nextDormant = dormantBtn.getAttribute('data-admin-dormant-next') === 'true';
      const prevText = dormantBtn.textContent;
      dormantBtn.disabled = true;
      dormantBtn.textContent = '처리 중...';
      try {
        const { error } = await supabaseClient.rpc('admin_set_bible_mem_dormant', {
          target_user_id: targetUid,
          dormant: nextDormant
        });
        if (error) {
          showToast('휴면 상태 변경 실패: Supabase 관리자 SQL이 적용되어 있는지 확인해주세요.');
          dormantBtn.disabled = false;
          dormantBtn.textContent = prevText;
          return;
        }
        adminMembersCache = adminMembersCache.map(m =>
          m.user_id === targetUid ? { ...m, is_dormant: nextDormant } : m
        );
        renderAdminMemberList();
        fetchCloudLeaderboard(true);
        showToast(nextDormant
          ? `'${targetName}' 회원을 휴면 계정으로 전환했습니다. (랭킹 숨김)`
          : `'${targetName}' 회원의 휴면 상태를 해제했습니다. (랭킹 복구)`);
      } catch (err) {
        showToast('휴면 상태 변경 중 오류가 발생했습니다.');
        dormantBtn.disabled = false;
        dormantBtn.textContent = prevText;
      }
      return;
    }

    // 2) 비밀번호 재설정 (임시 비밀번호 지정)
    const resetPwBtn = e.target.closest('button[data-admin-resetpw-uid]');
    if (resetPwBtn) {
      const targetUid = resetPwBtn.getAttribute('data-admin-resetpw-uid');
      const targetName = resetPwBtn.getAttribute('data-admin-resetpw-name');
      const newPw = window.prompt(`'${targetName}' 회원의 새 임시 비밀번호를 입력하세요 (6자 이상):`);
      if (newPw === null) return;
      if (newPw.length < 6) {
        showToast('비밀번호는 6자 이상이어야 합니다.');
        return;
      }
      const prevText = resetPwBtn.textContent;
      resetPwBtn.disabled = true;
      resetPwBtn.textContent = '변경 중...';
      try {
        const { error } = await supabaseClient.rpc('admin_reset_bible_mem_password', {
          target_user_id: targetUid,
          new_password: newPw
        });
        if (error) {
          showToast('비밀번호 재설정 실패: Supabase 관리자 SQL이 적용되어 있는지 확인해주세요.');
          return;
        }
        showToast(`'${targetName}' 회원의 비밀번호가 재설정되었습니다.`);
      } catch (err) {
        showToast('비밀번호 재설정 중 오류가 발생했습니다.');
      } finally {
        resetPwBtn.disabled = false;
        resetPwBtn.textContent = prevText;
      }
      return;
    }

    // 3) 강제 탈퇴
    const btn = e.target.closest('button[data-admin-delete-uid]');
    if (!btn) return;
    const targetUid = btn.getAttribute('data-admin-delete-uid');
    const targetName = btn.getAttribute('data-admin-delete-name');
    if (!targetUid) return;

    const ok = await showConfirmModal({
      title: '회원 강제 탈퇴',
      message: `'${targetName}' 회원의 계정과 모든 암송 진도·기록·랭킹을 영구 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`,
      confirmText: '강제 탈퇴',
      cancelText: '취소',
      danger: true
    });
    if (!ok) return;

    const prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '삭제 중...';
    try {
      const { error } = await supabaseClient.rpc('admin_delete_bible_mem_user', {
        target_user_id: targetUid
      });
      if (error) {
        showToast('삭제 실패: Supabase 관리자 삭제 함수(SQL)가 등록되어 있는지 확인해주세요.');
        btn.disabled = false;
        btn.textContent = prevText;
        return;
      }
      adminMembersCache = adminMembersCache.filter(m => m.user_id !== targetUid);
      renderAdminMemberList();
      fetchCloudLeaderboard(true);
      showToast(`'${targetName}' 회원이 강제 탈퇴 처리되었습니다.`);
    } catch (err) {
      showToast('삭제 처리 중 오류가 발생했습니다.');
      btn.disabled = false;
      btn.textContent = prevText;
    }
  });
}

els.logoutBtn.addEventListener('click', async () => {
  if (pendingCloudSync) {
    await pushCloudUserDataNow();
  }
  if (supabaseClient) {
    try { await supabaseClient.auth.signOut(); } catch (e) {}
  }
  state.currentUser = null;
  state.currentUserId = null;
  state.isDormant = false;
  state.syncStatus = 'idle';
  loadActiveUserData();
  els.authModal.classList.add('hidden');
  els.authModal.classList.remove('flex');
  renderAll();
  showToast('로그아웃되었습니다. (게스트 모드로 전환)');
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && pendingCloudSync) {
    pushCloudUserDataNow();
  }
});
window.addEventListener('pagehide', () => {
  if (pendingCloudSync) {
    pushCloudUserDataNow();
  }
});




els.openSettingsModalBtn.addEventListener('click', () => {
  applyDisplaySettings();
  els.settingsModal.classList.remove('hidden');
  els.settingsModal.classList.add('flex');
  if (window.lucide) window.lucide.createIcons();
});
els.closeSettingsModalBtn.addEventListener('click', () => {
  els.settingsModal.classList.add('hidden');
  els.settingsModal.classList.remove('flex');
});
els.settingsModal.addEventListener('click', (e) => {
  if (e.target === els.settingsModal) {
    els.settingsModal.classList.add('hidden');
    els.settingsModal.classList.remove('flex');
  }
});

els.sysFontSizeSlider.addEventListener('input', (e) => {
  state.displaySettings.sysSize = Number(e.target.value);
  applyDisplaySettings();
});
els.sysFontSelect.addEventListener('change', (e) => {
  state.displaySettings.sysFont = e.target.value;
  applyDisplaySettings();
});
els.scriptureFontSizeSlider.addEventListener('input', (e) => {
  state.displaySettings.scriptureSize = Number(e.target.value);
  applyDisplaySettings();
});
els.scriptureFontSelect.addEventListener('change', (e) => {
  state.displaySettings.scriptureFont = e.target.value;
  applyDisplaySettings();
});
els.resetDisplaySettingsBtn.addEventListener('click', () => {
  state.displaySettings = {
    sysSize: 16,
    sysFont: "'Inter', 'Noto Sans KR', sans-serif",
    scriptureSize: 20,
    scriptureFont: "'Noto Serif KR', Georgia, serif"
  };
  applyDisplaySettings();
  showToast('글꼴과 글자 크기가 기본값으로 초기화되었습니다.');
});

els.themeToggleBtn.addEventListener('click', () => {
  state.darkMode = !state.darkMode;
  applyTheme();
});

els.categorySelect.addEventListener('change', (e) => {
  state.selectedCategory = e.target.value;
  if (state.selectedCategory !== CATEGORY_CHAPTER) {
    const firstInCat = [...BUILTIN_MEMORIZE_LISTS, ...state.customChapters].find(c => c.category === state.selectedCategory);
    state.selectedChapterId = firstInCat ? firstInCat.id : '';
  }
  state.verseIndex = 0;
  resetStudySession();
  renderAll();
});

els.bookSelect.addEventListener('change', (e) => {
  state.selectedBookIdx = Number(e.target.value);
  state.selectedFullChapterNum = 1;
  state.verseIndex = 0;
  resetStudySession();
  renderAll();
});

els.fullChapterSelect.addEventListener('change', (e) => {
  state.selectedFullChapterNum = Number(e.target.value);
  state.verseIndex = 0;
  resetStudySession();
  renderAll();
});

els.chapterSelect.addEventListener('change', (e) => {
  state.selectedChapterId = e.target.value;
  state.verseIndex = 0;
  resetStudySession();
  renderAll();
});

els.modeTabs.forEach(btn => {
  btn.addEventListener('click', () => {
    state.mode = btn.dataset.mode;
    resetStudySession();
    if (state.mode === 'blank') {
      generateBlankIndices();
    }
    renderAll();
  });
});

function updateBlankPercent(val) {
  const clamped = Math.max(1, Math.min(100, parseInt(val, 10) || 10));
  state.blankRefOnly = false;
  state.blankPercent = clamped;
  safeSetStorage(STORAGE_KEYS.BLANK_PERCENT, clamped);
  els.blankPercentSlider.value = clamped;
  els.blankPercentInput.value = clamped;
  updateBlankRefOnlyUI();
  generateBlankIndices();
  renderPracticeArea();
}

els.blankPercentSlider.addEventListener('input', (e) => updateBlankPercent(e.target.value));
els.blankPercentInput.addEventListener('change', (e) => updateBlankPercent(e.target.value));
els.presetBtns.forEach(btn => {
  btn.addEventListener('click', () => updateBlankPercent(btn.dataset.preset));
});

if (els.blankRefOnlyBtn) {
  els.blankRefOnlyBtn.addEventListener('click', () => {
    state.blankRefOnly = !state.blankRefOnly;
    updateBlankRefOnlyUI();
    if (!state.blankRefOnly) {
      generateBlankIndices();
    }
    renderPracticeArea();
  });
}

[els.refBookInput, els.refChapterInput, els.refVerseInput].forEach((inp, idx, arr) => {
  if (!inp) return;
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      if (e.repeat || e.keyCode === 229) return;
      e.preventDefault();
      e.stopPropagation();
      if (idx < arr.length - 1) {
        arr[idx + 1].focus();
      } else {
        handleSubmit();
      }
    }
  });
});

els.reshuffleBlanksBtn.addEventListener('click', () => {
  if (state.blankRefOnly) return;
  generateBlankIndices();
  renderPracticeArea();
});

els.orderSeqBtn.addEventListener('click', () => {
  state.orderType = 'sequential';
  updateSessionOrderUI();
});

els.orderRandBtn.addEventListener('click', () => {
  state.orderType = 'random';
  updateSessionOrderUI();
});

els.idleStartBtn.addEventListener('click', startStudySession);

els.restartActiveSessionBtn.addEventListener('click', () => {
  startStudySession();
  showToast('처음부터 다시 시작합니다.');
});

els.stopActiveSessionBtn.addEventListener('click', () => {
  resetStudySession();
  renderAll();
  showToast('암송을 중단했습니다.');
});

els.sessionQuitBtn.addEventListener('click', () => {
  resetStudySession();
  renderAll();
});

els.sessionRestartBtn.addEventListener('click', () => {
  startStudySession();
});

els.prevVerseBtn.addEventListener('click', () => {
  stopVoiceRecognition();
  if (state.sessionActive && state.sessionPos > 0) {
    state.sessionPos--;
    state.verseIndex = state.sessionQueue[state.sessionPos];
    if (state.mode === 'blank') generateBlankIndices();
    renderVersePills();
    renderPracticeArea();
  }
});

els.nextVerseBtn.addEventListener('click', () => {
  stopVoiceRecognition();
  if (state.sessionActive && state.sessionPos < state.sessionQueue.length - 1) {
    state.sessionPos++;
    state.verseIndex = state.sessionQueue[state.sessionPos];
    if (state.mode === 'blank') generateBlankIndices();
    renderVersePills();
    renderPracticeArea();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  const modalOpen = [els.authModal, els.customModal, els.readModal, els.settingsModal, document.getElementById('adminModal'), document.getElementById('confirmModal')]
    .some(m => m && !m.classList.contains('hidden'));
  if (modalOpen) return;

  // 정답 확인 후 Enter 한 번 더 누르면 다음 절로 즉시 이동 (입력칸 포커스 여부 무관)
  if (e.key === 'Enter' && !e.repeat && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (state.sessionActive && state.awaitingNextAfterPass && ['copy', 'blank', 'recite'].includes(state.mode)) {
      if (Date.now() - (state.lastPassedAt || 0) < 150) return;
      const nextBtn = document.getElementById('goNextAfterPassBtn');
      if (nextBtn) {
        e.preventDefault();
        nextBtn.click();
        return;
      }
    }
  }

  if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if (!state.sessionActive || !['copy', 'blank', 'recite'].includes(state.mode)) return;


  e.preventDefault();
  if (e.key === 'ArrowLeft' && !els.prevVerseBtn.disabled) {
    els.prevVerseBtn.click();
  } else if (e.key === 'ArrowRight' && !els.nextVerseBtn.disabled) {
    els.nextVerseBtn.click();
  }
});

els.clearInputBtn.addEventListener('click', () => {
  state.awaitingNextAfterPass = false;
  stopVoiceRecognition();
  resetRefInputsStyle();
  if (state.mode === 'blank') {
    els.blankTokensContainer.querySelectorAll('.blank-input').forEach(inp => {
      inp.value = '';
      inp.classList.remove('border-red-500', 'bg-red-50', 'dark:bg-red-950/40', 'border-emerald-500', 'bg-emerald-50/70', 'dark:bg-emerald-950/40');
      inp.classList.add('border-amber-400/80');
    });
  } else {
    els.verseInput.value = '';
    els.verseInput.focus();
  }
  els.feedbackArea.classList.add('hidden');
});

els.submitBtn.addEventListener('click', handleSubmit);

els.verseInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.repeat && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    e.stopPropagation();
    handleSubmit();
  }
});
// =========================================================================
// 10.5. Voice Recognition (Web Speech API - 한국어 음성 입력)
// =========================================================================
const voiceState = {
  recognition: null,
  active: false,
  kind: null,       // 'verse' | 'blank' | 'exam'
  targetEl: null,
  btnEl: null,
  baseText: '',
  finalTranscript: '',
  lastFocusedBlank: null
};

document.addEventListener('focusin', (e) => {
  if (e.target && e.target.classList && e.target.classList.contains('blank-input')) {
    voiceState.lastFocusedBlank = e.target;
  }
});

function parseSpokenBibleRef(spoken) {
  let s = (spoken || '').trim();
  if (!s) return null;
  // Normalize spoken range words like "에서", "부터", "물결" -> "-"
  s = s.replace(/(\d+)\s*(?:에서|부터|~|～|다시)\s*(\d+)/g, '$1-$2');
  s = s.replace(/(\d+)\s*(?:및|하고|이랑|과|와)\s*(\d+)/g, '$1,$2');
  const m = s.match(/^([가-힣\s]+?)\s*(\d+)\s*(?:장|편)\s*([\d,\-\s]+?)\s*절?$/);
  if (m) {
    return {
      book: m[1].replace(/\s+/g, ''),
      chapter: m[2].trim(),
      verseNum: m[3].replace(/\s+/g, '')
    };
  }
  // Fallback: "요한복음 3 16"
  const m2 = s.match(/^([가-힣]+)\s+(\d+)\s+([\d,\-]+)$/);
  if (m2) {
    return { book: m2[1], chapter: m2[2], verseNum: m2[3] };
  }
  return null;
}

function updateVoiceButtonUI(btnEl, isRecording, kind) {
  if (!btnEl) return;
  if (kind === 'exam') {
    if (isRecording) {
      btnEl.className = 'inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold bg-red-600 border border-red-600 text-white animate-pulse transition';
      btnEl.innerHTML = '<span>■ 중지</span>';
    } else {
      btnEl.className = 'inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-400 transition';
      btnEl.innerHTML = '<span>🎤 음성</span>';
    }
    return;
  }

  if (isRecording) {
    btnEl.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold bg-red-600 border border-red-600 text-white transition shrink-0';
    btnEl.innerHTML = '<i data-lucide="mic-off" class="w-3.5 h-3.5"></i><span>음성 중지</span>';
  } else {
    btnEl.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-amber-50 dark:hover:bg-amber-950/30 hover:border-amber-500 transition shrink-0';
    btnEl.innerHTML = '<i data-lucide="mic" class="w-3.5 h-3.5 text-amber-700 dark:text-amber-400"></i><span>음성 입력</span>';
  }
  if (els.voiceStatusText) {
    els.voiceStatusText.classList.toggle('hidden', !(isRecording && kind === 'verse'));
  }
  if (window.lucide) window.lucide.createIcons();
}

function stopVoiceRecognition() {
  const prevBtn = voiceState.btnEl;
  const prevKind = voiceState.kind;
  voiceState.active = false;
  if (voiceState.recognition) {
    try {
      voiceState.recognition.onresult = null;
      voiceState.recognition.onerror = null;
      voiceState.recognition.onend = null;
      voiceState.recognition.stop();
    } catch (e) {}
    voiceState.recognition = null;
  }
  voiceState.kind = null;
  voiceState.targetEl = null;
  voiceState.btnEl = null;
  voiceState.baseText = '';
  voiceState.finalTranscript = '';
  if (prevBtn) updateVoiceButtonUI(prevBtn, false, prevKind);
  if (els.voiceStatusText) els.voiceStatusText.classList.add('hidden');
}

function toggleVoiceRecognition({ kind, targetEl, btnEl }) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    showToast('이 브라우저는 음성 인식을 지원하지 않습니다. Chrome, Edge 또는 Safari를 사용해주세요.');
    return;
  }

  // Clicking the same active button stops recording
  if (voiceState.active && voiceState.btnEl === btnEl) {
    stopVoiceRecognition();
    return;
  }

  // Stop any other active recording first
  if (voiceState.active) {
    stopVoiceRecognition();
  }

  let resolvedTarget = targetEl;
  if (kind === 'blank' && !state.blankRefOnly) {
    const inputs = Array.from(els.blankTokensContainer.querySelectorAll('.blank-input'));
    if (inputs.length === 0) return;
    if (voiceState.lastFocusedBlank && inputs.includes(voiceState.lastFocusedBlank)) {
      resolvedTarget = voiceState.lastFocusedBlank;
    } else {
      resolvedTarget = inputs.find(i => !i.value.trim()) || inputs[0];
    }
    resolvedTarget.focus();
  }

  const rec = new SpeechRec();
  rec.lang = 'ko-KR';
  rec.continuous = kind !== 'blank';
  rec.interimResults = true;

  voiceState.recognition = rec;
  voiceState.active = true;
  voiceState.kind = kind;
  voiceState.targetEl = resolvedTarget;
  voiceState.btnEl = btnEl;
  voiceState.finalTranscript = '';
  voiceState.baseText = (resolvedTarget && resolvedTarget.value) ? resolvedTarget.value.trim() : '';

  updateVoiceButtonUI(btnEl, true, kind);

  rec.onresult = (event) => {
    let interim = '';
    let newlyFinal = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      const txt = (res[0] && res[0].transcript) ? res[0].transcript : '';
      if (res.isFinal) {
        newlyFinal += txt;
      } else {
        interim += txt;
      }
    }
    if (newlyFinal) {
      voiceState.finalTranscript = (voiceState.finalTranscript + ' ' + newlyFinal).trim();
    }
    const combinedSpoken = (voiceState.finalTranscript + (interim ? ' ' + interim : '')).trim();

    if (kind === 'blank' && state.blankRefOnly) {
      const parsed = parseSpokenBibleRef(combinedSpoken);
      if (parsed) {
        els.refBookInput.value = parsed.book;
        els.refChapterInput.value = parsed.chapter;
        els.refVerseInput.value = parsed.verseNum;
      } else {
        els.refBookInput.value = combinedSpoken;
      }
      return;
    }

    if (kind === 'blank' && resolvedTarget) {
      resolvedTarget.value = combinedSpoken;
      if (newlyFinal) {
        const inputs = Array.from(els.blankTokensContainer.querySelectorAll('.blank-input'));
        const curIdx = inputs.indexOf(resolvedTarget);
        if (curIdx >= 0 && curIdx < inputs.length - 1) {
          inputs[curIdx + 1].focus();
          voiceState.lastFocusedBlank = inputs[curIdx + 1];
        }
      }
      return;
    }

    if (resolvedTarget) {
      const prefix = voiceState.baseText ? voiceState.baseText + ' ' : '';
      resolvedTarget.value = (prefix + combinedSpoken).trim();
      resolvedTarget.scrollTop = resolvedTarget.scrollHeight;
    }
  };

  rec.onerror = (event) => {
    const err = event.error;
    if (err === 'not-allowed' || err === 'service-not-allowed') {
      showToast('마이크 권한이 거부되었습니다. 브라우저 설정에서 마이크를 허용해주세요.');
    } else if (err === 'no-speech') {
      showToast('음성이 감지되지 않았습니다. 다시 시도해주세요.');
    } else if (err === 'audio-capture') {
      showToast('마이크를 찾을 수 없습니다. 마이크 연결을 확인해주세요.');
    } else if (err !== 'aborted') {
      showToast('음성 인식 중 오류가 발생했습니다. 다시 시도해주세요.');
    }
    stopVoiceRecognition();
  };

  rec.onend = () => {
    if (voiceState.recognition === rec) {
      stopVoiceRecognition();
    }
  };

  try {
    rec.start();
  } catch (e) {
    stopVoiceRecognition();
    showToast('음성 인식을 시작할 수 없습니다. 잠시 후 다시 시도해주세요.');
  }
}

if (els.voiceInputBtn) {
  els.voiceInputBtn.addEventListener('click', () => {
    toggleVoiceRecognition({ kind: 'verse', targetEl: els.verseInput, btnEl: els.voiceInputBtn });
  });
}

if (els.blankVoiceBtn) {
  els.blankVoiceBtn.addEventListener('click', () => {
    toggleVoiceRecognition({ kind: 'blank', targetEl: null, btnEl: els.blankVoiceBtn });
  });
}


els.toggleHintBtn.addEventListener('click', () => {
  state.hintShown = !state.hintShown;
  if (state.hintShown) {
    const words = getCurrentVerse().trim().split(/\s+/);
    els.reciteHintBox.textContent = `첫 어절 힌트: "${words[0] || ''}"`;
    els.reciteHintBox.classList.remove('hidden');
  } else {
    els.reciteHintBox.classList.add('hidden');
  }
});

els.resetProgressBtn.addEventListener('click', () => {
  const ch = getCurrentChapter();
  if (ch.id && state.progress[ch.id]) {
    state.progress[ch.id][state.mode] = [];
    persistActiveUserData();
  }
  renderVersePills();
  renderPracticeArea();
  showToast('현재 단계 진행도가 초기화되었습니다.');
});

// Full Bible Notice Banner & Modal Actions
els.retryFetchBibleBtn.addEventListener('click', () => tryFetchFullBible());
els.bannerBibleJsonInput.addEventListener('change', (e) => {
  handleBibleJsonFile(e.target.files[0]);
  e.target.value = '';
});
els.switchToBuiltinBtn.addEventListener('click', () => {
  state.selectedCategory = CATEGORY_CHAPTER;
  state.selectedBookIdx = 18;
  state.selectedFullChapterNum = 23;
  state.verseIndex = 0;
  resetStudySession();
  if (state.mode === 'blank') generateBlankIndices();
  renderAll();
});

// Read Modal
els.openReadModalBtn.addEventListener('click', () => {
  const ch = getCurrentChapter();
  if (!ch.isLoaded) {
    showToast(ch.isEmptyCustom ? '등록된 암송 목록이 없습니다.' : '먼저 전체 성경 데이터를 불러와 주세요.');
    return;
  }
  els.readModalTitle.textContent = ch.title;
  els.readModalBody.innerHTML = ch.verses.map((vObj, i) => `
    <div class="flex gap-3">
      <span class="text-xs font-sans font-bold text-amber-700 dark:text-amber-400 pt-1.5 shrink-0">${ch.requiresRef && vObj.book ? escapeHtml(formatRefDisplay(vObj)) : (i + 1)}</span>
      <p>${escapeHtml(vObj.text)}</p>
    </div>
  `).join('');
  els.readModal.classList.remove('hidden');
  els.readModal.classList.add('flex');
});

els.closeReadModalBtn.addEventListener('click', () => {
  els.readModal.classList.add('hidden');
  els.readModal.classList.remove('flex');
});
els.readModal.addEventListener('click', (e) => {
  if (e.target === els.readModal) {
    els.readModal.classList.add('hidden');
    els.readModal.classList.remove('flex');
  }
});

// Custom List Modal
els.openCustomModalBtn.addEventListener('click', () => openCustomModalWithCategory(state.selectedCategory));
els.emptyAddCustomBtn.addEventListener('click', () => openCustomModalWithCategory(state.selectedCategory));

els.addVerseRowBtn.addEventListener('click', () => createCustomVerseRow());

els.closeCustomModalBtn.addEventListener('click', () => {
  els.customModal.classList.add('hidden');
  els.customModal.classList.remove('flex');
});
els.customModal.addEventListener('click', (e) => {
  if (e.target === els.customModal) {
    els.customModal.classList.add('hidden');
    els.customModal.classList.remove('flex');
  }
});

els.addCustomForm.addEventListener('submit', (e) => {
  e.preventDefault();
  let category = els.customCategoryInput.value.trim() || '내 암송 목록';
  if (RESERVED_BUILTIN_CATEGORIES.includes(category) || category === CATEGORY_CHAPTER) {
    showToast(`'${category}'은(는) 내장 전용 분류이므로 다른 분류 이름을 입력해주세요.`);
    els.customCategoryInput.focus();
    return;
  }
  const title = els.customTitleInput.value.trim();

  const rows = Array.from(els.customVerseRows.querySelectorAll('.custom-verse-row'));
  const verses = rows.map(r => ({
    book: r.querySelector('.row-book').value.trim(),
    chapter: r.querySelector('.row-chapter').value.trim().replace(/(장|편)$/, ''),
    verseNum: r.querySelector('.row-verse').value.trim().replace(/절$/, ''),
    text: r.querySelector('.row-text').value.trim()
  })).filter(v => v.book && v.chapter && v.verseNum && v.text);

  if (!title || verses.length === 0) {
    showToast('목록 제목과 성경·장·절·본문을 모두 입력해주세요.');
    return;
  }

  const newChapter = {
    id: 'custom-' + Date.now(),
    category,
    title,
    verses
  };

  state.customChapters.push(newChapter);
  persistActiveUserData();

  state.selectedCategory = category;
  state.selectedChapterId = newChapter.id;
  state.verseIndex = 0;
  resetStudySession();
  if (state.mode === 'blank') generateBlankIndices();

  els.customTitleInput.value = '';
  els.customVerseRows.innerHTML = '';
  createCustomVerseRow();
  renderCustomListManager();
  renderAll();
  showToast(`'${title}' 목록이 저장되었습니다!`);
});

els.exportJsonBtn.addEventListener('click', () => {
  const dataStr = JSON.stringify(state.customChapters, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'my-bible-memorize-lists.json';
  a.click();
  URL.revokeObjectURL(url);
  showToast('JSON 파일로 내보냈습니다.');
});

els.importJsonInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const parsed = JSON.parse(ev.target.result);
      if (!Array.isArray(parsed)) throw new Error('Invalid format');
      const valid = parsed.filter(item => item && item.title && Array.isArray(item.verses) && item.verses.length > 0);
      if (valid.length === 0) throw new Error('No valid chapters');
      valid.forEach(item => {
        state.customChapters.push({
          id: item.id || ('custom-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
          category: item.category || '성구 암송',
          title: item.title,
          verses: item.verses
        });
      });
      persistActiveUserData();
      renderCustomListManager();
      renderAll();
      showToast(`${valid.length}개의 목록을 가져왔습니다.`);
    } catch (err) {
      showToast('올바른 JSON 파일 형식이 아닙니다.');
    }
    e.target.value = '';
  };
  reader.readAsText(file);
});

// =========================================================================
// 12. Init
// =========================================================================
window.addEventListener('DOMContentLoaded', async () => {
  // PWA Service Worker 등록
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  const favBtnEl = document.getElementById('toggleFavoriteBtn');
  if (favBtnEl) favBtnEl.addEventListener('click', toggleCurrentFavorite);
  const favChipListEl = document.getElementById('favoritesChipList');
  if (favChipListEl) {
    favChipListEl.addEventListener('click', (e) => {
      const rmBtn = e.target.closest('button[data-fav-remove]');
      if (rmBtn) {
        const key = rmBtn.getAttribute('data-fav-remove');
        const favs = getFavoritesList();
        const idx = favs.findIndex(f => f.key === key);
        if (idx >= 0) {
          const title = favs[idx].title;
          favs.splice(idx, 1);
          persistActiveUserData();
          renderFavoritesUI();
          showToast(`'${title}' 즐겨찾기를 해제했습니다.`);
        }
        return;
      }
      const jumpBtn = e.target.closest('button[data-fav-jump]');
      if (jumpBtn) {
        jumpToFavorite(jumpBtn.getAttribute('data-fav-jump'));
      }
    });
  }

  loadActiveUserData();
  populateBookSuggestions();
  createCustomVerseRow();
  populateFontSelects();
  applyDisplaySettings();
  applyTheme();
  renderAll();

  // Supabase 세션 복원 (암송 앱 전용 @biblemem.local 계정만 인식)
  if (supabaseClient) {
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      const u = session?.user;
      if (u && ((u.email || '').endsWith('@' + BIBLE_MEM_EMAIL_DOMAIN) || u.user_metadata?.app === 'bible_mem')) {
        state.currentUserId = u.id;
        state.currentUser = u.user_metadata?.username || '회원';
        loadActiveUserData();
        renderAll();
        await fetchCloudUserData(u.id, state.currentUser);
        renderAll();
      }
    } catch (e) {
      console.warn('Session restore failed:', e);
    }
    fetchCloudLeaderboard(true);
  }

  const cached = await loadBibleFromDB();
  if (cached && cached.chapterCount > 0) {
    state.fullBibleData = cached;
    renderAll();
  } else {
    tryFetchFullBible().catch(() => {});
  }
});
