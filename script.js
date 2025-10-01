/* ==============================
   Global state
   ============================== */
let currentScreen = 'setupScreen';
let candidates = [];
let rolesMeta = {};
let db, auth, userId, studentsCollection;
let appId;

// Role & candidate view state
let currentRole = '';
let currentCandidateId = null;

// Search & sort/filter state
let isSearchByStudent = true;
let filteredCandidates = [];
let currentSortColumn = 'score';
let sortDirection = 'desc';

// Pagination for roles grid
let rolesArrayAll = [];
let currentPage = 0;
const pageSize = 6; // 3 columns × 2 rows

// ==============================
// Imports
// ==============================
import { studentData } from './student_data.js';
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
    getFirestore,
    collection,
    addDoc,
    onSnapshot,
    getDocs,
    doc,
    updateDoc,
    getDoc,
    query,
    where,
    setDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* ==============================
   Firebase config
   ============================== */
const firebaseConfig = {
    apiKey: "AIzaSyChp63j1VshEjpL6_i0z8UTvXkq6tFZe44",
    authDomain: "hirescope-9d7d7.firebaseapp.com",
    projectId: "hirescope-9d7d7",
    storageBucket: "hirescope-9d7d7.appspot.com",    // ✅ corrected bucket
    messagingSenderId: "170636407926",
    appId: "1:170636407926:web:2bf5ba1d3773c22f861b57"
};
const authStatusEl = document.getElementById('authStatus');

/* ==============================
   Firebase bootstrap
   ============================== */
async function initFirebase() {
    const app = initializeApp(firebaseConfig);
    appId = firebaseConfig.appId;
    db = getFirestore(app);
    auth = getAuth(app);

    // Sign in anonymously and set up listeners
    await signInAnonymously(auth);

    onAuthStateChanged(auth, async (user) => {
        if (user) {
            userId = user.uid;
            if (authStatusEl) {
                authStatusEl.textContent = 'Connected Successfully!';
                authStatusEl.style.color = '#28a745';
            }
            studentsCollection = collection(db, `artifacts/${appId}/public/data/students`);

            // Seed sample students if collection is empty
            const snap = await getDocs(studentsCollection);
            if (snap.empty) await createStudentData();

            // Set up realtime updates and UI
            setupRealtimeListener();
            initFiltersUI();
            initSortUI();
            initSearchUI();
            initCarouselArrows();
        } else {
            userId = 'anonymous';
            if (authStatusEl) authStatusEl.textContent = 'Signed in anonymously.';
        }
    });
}

// Seed sample data if collection is empty
async function createStudentData() {
    for (const s of studentData) {
        await addDoc(studentsCollection, s);
    }
}

/* ==============================
   Realtime listener
   ============================== */
function setupRealtimeListener() {
    onSnapshot(
        studentsCollection,
        (snapshot) => {
            candidates = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
            refreshRolesMeta();
            renderJobsGrid();
            if (currentScreen === 'candidatesScreen') renderCandidatesWithFilters();
        },
        (error) => {
            console.error('onSnapshot error:', error);
            showNotification(`Error: ${error.message}`, 'error');
        }
    );
}

function refreshRolesMeta() {
    rolesMeta = {};
    for (const c of candidates) {
        if (!rolesMeta[c.role]) rolesMeta[c.role] = { status: 'Active', count: 0, scoring: {} };
        rolesMeta[c.role].count += 1;
        if (c.roleStatus) rolesMeta[c.role].status = c.roleStatus;
    }
    rolesArrayAll = Object.entries(rolesMeta);
    if (currentPage * pageSize >= rolesArrayAll.length) currentPage = 0;
}

/* ==============================
   UI helpers
   ============================== */
function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const target = document.getElementById(screenId);
    if (target) target.classList.add('active');
    currentScreen = screenId;
}

function showNotification(message, type = 'info') {
    const container = document.getElementById('notificationContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `notification notification-${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
        el.classList.add('hidden');
        setTimeout(() => el.remove(), 300);
    }, 4000);
}

/* ==============================
   Roles grid (home) with pagination
   ============================== */
function renderJobsGrid() {
    const grid = document.getElementById('jobsGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const start = currentPage * pageSize;
    const visibleRoles = rolesArrayAll.slice(start, start + pageSize);

    visibleRoles.forEach(([role, meta]) => {
        const card = document.createElement('div');
        card.className = 'job-card';
        card.setAttribute('onclick', `goToCandidates('${role.replace(/'/g, "\\'")}')`);
        card.innerHTML = `
            <div class="job-title">${role}</div>
            <div class="job-applications">${meta.count} applications (${meta.status})</div>
        `;
        grid.appendChild(card);
    });

    const leftBtn = document.getElementById('carouselLeft');
    const rightBtn = document.getElementById('carouselRight');
    if (leftBtn) leftBtn.disabled = currentPage === 0;
    if (rightBtn) rightBtn.disabled = start + pageSize >= rolesArrayAll.length;
}

function initCarouselArrows() {
    const leftBtn = document.getElementById('carouselLeft');
    const rightBtn = document.getElementById('carouselRight');

    if (leftBtn && rightBtn) {
        leftBtn.addEventListener('click', () => {
            if (currentPage > 0) {
                currentPage--;
                renderJobsGrid();
            }
        });
        rightBtn.addEventListener('click', () => {
            if ((currentPage + 1) * pageSize < rolesArrayAll.length) {
                currentPage++;
                renderJobsGrid();
            }
        });
    }
}

/* ==============================
   Navigation
   ============================== */
window.goToHome = function () { showScreen('homeScreen'); };

/* ---- Scoring Criteria cache per current role ---- */
let currentRoleCriteria = null;
const DEFAULT_CRITERIA = {
    skillsWeight: 0.30,
    experienceWeight: 0.30,
    achievementsWeight: 0.20,
    growthPotentialWeight: 0.20
};

/* Roles collection for per-role settings */
let rolesCollectionPath = null;

async function getRoleCriteria(role) {
    try {
        if (!rolesCollectionPath) {
            rolesCollectionPath = `artifacts/${appId}/public/data/roles`;
        }
        const roleRef = doc(db, rolesCollectionPath, encodeURIComponent(role));
        const snap = await getDoc(roleRef);
        if (snap.exists() && snap.data().scoringCriteria) {
            return snap.data().scoringCriteria;
        }
        await setDoc(roleRef, { scoringCriteria: DEFAULT_CRITERIA }, { merge: true });
        return DEFAULT_CRITERIA;
    } catch (e) {
        console.warn('getRoleCriteria error, using defaults:', e);
        return DEFAULT_CRITERIA;
    }
}

window.connectGreenhouse = async function () {
  const key = document.getElementById('greenhouseKey').value.trim();
  const status = document.getElementById('greenhouseStatus');
  const proceedBtn = document.getElementById('proceedBtn');

  if (!key) {
    showNotification('Please enter your Greenhouse API key.', 'error');
    return;
  }

  // TODO: add real API check if needed
  if (status) status.textContent = 'Connected (stub).';
  showNotification('Greenhouse key accepted.', 'success');

  // ✅ show and enable Proceed button
  if (proceedBtn) {
    proceedBtn.classList.remove('hidden');
    proceedBtn.disabled = false;
  }
};


async function saveRoleCriteria(role, criteria) {
    if (!rolesCollectionPath) {
        rolesCollectionPath = `artifacts/${appId}/public/data/roles`;
    }
    const roleRef = doc(db, rolesCollectionPath, encodeURIComponent(role));
    await setDoc(roleRef, { scoringCriteria: criteria }, { merge: true });
}

window.goToCandidates = async function (role) {
    currentRole = role;
    const rb = document.getElementById('roleBreadcrumb');
    const prb = document.getElementById('profileRoleBreadcrumb');
    if (rb) rb.textContent = role;
    if (prb) prb.textContent = role;

    const sSlider = document.getElementById('scoreSlider');
    const sLabel = document.getElementById('scoreLabel');
    const hGems = document.getElementById('hiddenGems');
    const sSelect = document.getElementById('sortSelect');
    if (sSlider) sSlider.value = 50;
    if (sLabel) sLabel.textContent = 50;
    if (hGems) hGems.checked = false;
    if (sSelect) sSelect.value = 'name';      // ✅ default to Name
    currentSortColumn = 'name';               // ✅ default to Name
    sortDirection = 'asc';                    // ✅ ascending order

    currentRoleCriteria = await getRoleCriteria(currentRole);

    showScreen('candidatesScreen');
    renderCandidatesWithFilters();
};

/* ==============================
   Role actions
   ============================== */
window.archiveRole = async function () {
    if (!currentRole) return;
    const yes = confirm(`Archive role '${currentRole}'?`);
    if (!yes) return;
    await setRoleStatusForAll(currentRole, 'Archived');
    showNotification(`Role '${currentRole}' archived.`, 'info');
    renderJobsGrid();
};

window.deleteRole = async function () {
    if (!currentRole) return;
    const yes = confirm(`Delete role '${currentRole}'?`);
    if (!yes) return;
    await setRoleStatusForAll(currentRole, 'Deleted');
    showNotification(`Role '${currentRole}' deleted (soft).`, 'error');
    renderJobsGrid();
};

async function setRoleStatusForAll(role, status) {
    const qRef = query(studentsCollection, where('role', '==', role));
    const snap = await getDocs(qRef);
    const updates = [];
    snap.forEach(docSnap => {
        updates.push(updateDoc(doc(db, `artifacts/${appId}/public/data/students`, docSnap.id), {
            roleStatus: status
        }));
    });
    await Promise.all(updates);
}

/* ==============================
   Scoring: compute weighted score
   ============================== */
function computeCandidateScore(c) {
    const hasSub =
        c.skillsScore != null ||
        c.experienceScore != null ||
        c.achievementsScore != null ||
        c.growthPotentialScore != null;

    if (hasSub) {
        const crit = currentRoleCriteria || DEFAULT_CRITERIA;
        const s = (Number(c.skillsScore) || 0) * crit.skillsWeight +
                  (Number(c.experienceScore) || 0) * crit.experienceWeight +
                  (Number(c.achievementsScore) || 0) * crit.achievementsWeight +
                  (Number(c.growthPotentialScore) || 0) * crit.growthPotentialWeight;
        return Math.round(s);
    }
    return Number(c.score) || 0;
}

/* ==============================
   Scoring Criteria Modal (UI)
   ============================== */
function renderScoringForm(container, criteria) {
    container.innerHTML = '';
    const rows = [
        ['Skills Weight (%)', 'skillsWeight'],
        ['Experience Weight (%)', 'experienceWeight'],
        ['Achievements Weight (%)', 'achievementsWeight'],
        ['Growth Potential Weight (%)', 'growthPotentialWeight']
    ];
    rows.forEach(([label, key]) => {
        const div = document.createElement('div');
        div.className = 'scoring-row';
        div.innerHTML = `
            <label>${label}</label>
            <input type="number" id="${key}" min="0" max="100" value="${Math.round((criteria[key] || 0) * 100)}">
        `;
        container.appendChild(div);
    });
}

window.openScoringModal = async function () {
    if (!currentRole) {
        showNotification('Open a role first.', 'error');
        return;
    }
    const modal = document.getElementById('scoringModal');
    const form = document.getElementById('scoringForm');
    const criteria = await getRoleCriteria(currentRole);
    currentRoleCriteria = criteria;
    if (form) renderScoringForm(form, criteria);
    if (modal) modal.style.display = 'flex';
};

window.closeScoringModal = function () {
    const modal = document.getElementById('scoringModal');
    if (modal) modal.style.display = 'none';
};

window.saveScoringCriteria = async function () {
    if (!currentRole) return;
    const getPct = id => Math.max(0, Math.min(100, Number(document.getElementById(id)?.value || 0))) / 100;

    const data = {
        skillsWeight: getPct('skillsWeight'),
        experienceWeight: getPct('experienceWeight'),
        achievementsWeight: getPct('achievementsWeight'),
        growthPotentialWeight: getPct('growthPotentialWeight')
    };

    const sum = Object.values(data).reduce((a, b) => a + b, 0) || 1;
    const normalized = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v / sum]));

    await saveRoleCriteria(currentRole, normalized);
    currentRoleCriteria = normalized;
    showNotification('Scoring criteria saved for this role.', 'success');
    renderCandidatesWithFilters();
    closeScoringModal();
};

/* ==============================
   Candidates list + filters/sort
   ============================== */
function renderCandidatesWithFilters() {
    const roleCandidates = candidates.filter(c => c.role === currentRole);
    roleCandidates.forEach(c => c._computedScore = computeCandidateScore(c));

    const scoreSlider = document.getElementById('scoreSlider');
    const showHiddenEl = document.getElementById('hiddenGems');
    const scoreThreshold = parseInt(scoreSlider?.value ?? '0', 10) || 0;
    const showHidden = !!showHiddenEl?.checked;
    const statusChecks = Array.from(
        document.querySelectorAll('.status-filter-group input[type="checkbox"]:checked')
    ).map(cb => cb.value.toLowerCase());

    filteredCandidates = roleCandidates.filter(c => {
        const sc = Number(c._computedScore) || 0;
        const meetsScore = sc >= scoreThreshold;
        const hidden = (c.status || '').toLowerCase().includes('hidden');
        const status = (c.status || 'Active').toLowerCase();
        const matchesStatus = statusChecks.length === 0 || statusChecks.includes(status);
        return showHidden ? (meetsScore && matchesStatus) : (meetsScore && matchesStatus && !hidden);
    });

    const countEl = document.getElementById('candidateCount');
    if (countEl) countEl.textContent = `${filteredCandidates.length} students`;

    sortTable(currentSortColumn, sortDirection, true);
}

function renderCandidatesTable(data = filteredCandidates) {
    const tb = document.getElementById('candidatesTableBody');
    if (!tb) return;
    tb.innerHTML = '';
    if (!data.length) {
        tb.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:20px;">No candidates match your filters.</td></tr>';
        return;
    }
    data.forEach(c => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><a href="#" class="candidate-name" onclick="viewProfile('${c.id}')">${c.name}</a></td>
            <td><span class="score-badge">${Number(c._computedScore ?? c.score) || 0}</span></td>
            <td><span class="status-badge status-${(c.status || 'active').toLowerCase().replace(/\s/g,'')}">${c.status || 'Active'}</span></td>
            <td>${c.quickSummary || 'N/A'}</td>
        `;
        tb.appendChild(tr);
    });
}

function initFiltersUI() {
    const overlay = document.getElementById('filtersOverlay');
    const toggle = document.getElementById('filtersToggle');
    const closeBtn = document.getElementById('closeFilters');
    const slider = document.getElementById('scoreSlider');
    const scoreLabel = document.getElementById('scoreLabel');
    const applyBtn = document.getElementById('applyFiltersBtn');

    if (!overlay || !toggle || !closeBtn || !slider || !scoreLabel || !applyBtn) {
        console.warn('Filters UI not found, retrying in 120ms');
        setTimeout(initFiltersUI, 120);
        return;
    }

    toggle.addEventListener('click', () => overlay.classList.remove('hidden'));
    closeBtn.addEventListener('click', () => overlay.classList.add('hidden'));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.classList.add('hidden'); });
    slider.addEventListener('input', () => { scoreLabel.textContent = slider.value; });
    applyBtn.addEventListener('click', () => {
        renderCandidatesWithFilters();
        showNotification('Filters applied.', 'info');
        overlay.classList.add('hidden');
    });
}

function initSortUI() {
    const sortSelect = document.getElementById('sortSelect');
    if (sortSelect) {
        sortSelect.addEventListener('change', () => {
            currentSortColumn = sortSelect.value;
            sortDirection = currentSortColumn === 'score' ? 'desc' : 'asc';
            sortTable(currentSortColumn, sortDirection);
        });
    }
}

window.sortTable = function (column, direction, silent = false) {
    if (!column) return;
    if (!direction) {
        if (column === currentSortColumn) {
            sortDirection = (sortDirection === 'asc') ? 'desc' : 'asc';
        } else {
            currentSortColumn = column;
            sortDirection = (column === 'score') ? 'desc' : 'asc';
        }
    } else {
        currentSortColumn = column;
        sortDirection = direction;
    }

    if (currentSortColumn === 'score') {
        filteredCandidates.sort((a, b) => (sortDirection === 'asc' ?
            (Number(a._computedScore ?? a.score) || 0) - (Number(b._computedScore ?? b.score) || 0) :
            (Number(b._computedScore ?? b.score) || 0) - (Number(a._computedScore ?? a.score) || 0))
        );
    } else {
        filteredCandidates.sort((a, b) => {
            const valA = (a[currentSortColumn] || '').toString().toLowerCase();
            const valB = (b[currentSortColumn] || '').toString().toLowerCase();
            return sortDirection === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
        });
    }

    renderCandidatesTable(filteredCandidates);
    if (!silent) {
        const sortSelect = document.getElementById('sortSelect');
        if (sortSelect) sortSelect.value = currentSortColumn;
    }
};

/* ==============================
   Export CSV
   ============================== */
window.exportData = function () {
    const rows = [['Name', 'Score', 'Status', 'Summary']];
    filteredCandidates.forEach(c => rows.push([
        c.name || '',
        Number(c._computedScore ?? c.score) || 0,
        c.status || '',
        c.quickSummary || ''
    ]));
    const csv = rows.map(r => r.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(currentRole || 'role').replace(/\s+/g,'_')}_candidates.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotification('CSV exported for current list.', 'success');
};

function escapeCsv(v) {
    const s = (v ?? '').toString();
    return /[",\n]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s;
}

/* ==============================
   Search (students / roles)
   ============================== */
function initSearchUI() {
    const searchInput = document.getElementById('searchInput');
    const studentBtn = document.getElementById('searchStudentBtn');
    const roleBtn = document.getElementById('searchRoleBtn');
    const resultsPanel = document.getElementById('searchResults');
    const jobsSection = document.getElementById('recentJobsSection');
    const header = document.getElementById('searchTableHeader');
    const tbody = document.getElementById('searchTableBody');
    const msg = document.getElementById('noResultsMessage');

    if (!searchInput || !studentBtn || !roleBtn || !resultsPanel || !jobsSection || !header || !tbody || !msg) {
        console.warn('Search UI not found, retrying in 120ms');
        setTimeout(initSearchUI, 120);
        return;
    }

    function renderSearchStudents(list) {
        tbody.innerHTML = '';
        if (!list.length) { msg.style.display = 'block'; return; }
        msg.style.display = 'none';
        list.forEach(c => {
            const displayScore = currentRole ? computeCandidateScore(c) : (Number(c.score) || 0);
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><a href="#" class="candidate-name" onclick="viewProfile('${c.id}')">${c.name}</a></td>
                <td><span class="score-badge">${displayScore}</span></td>
                <td>${c.quickSummary || 'N/A'}</td>`;
            tbody.appendChild(tr);
        });
    }

    function renderSearchRoles(list) {
        tbody.innerHTML = '';
        if (!list.length) { msg.style.display = 'block'; return; }
        msg.style.display = 'none';
        list.forEach(([role, meta]) => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><a href="#" onclick="goToCandidates('${role.replace(/'/g, "\\'")}');return false;">${role}</a></td>
                <td>${meta.status}</td>
                <td>${meta.count}</td>`;
            tbody.appendChild(tr);
        });
    }

    function handleSearch() {
        const term = (searchInput.value || '').toLowerCase().trim();
        if (!term) {
            jobsSection.classList.remove('hidden');
            resultsPanel.classList.add('hidden');
            return;
        }
        jobsSection.classList.add('hidden');
        resultsPanel.classList.remove('hidden');

        if (isSearchByStudent) {
            header.innerHTML = '<tr><th>Name</th><th>Score</th><th>Quick Summary</th></tr>';
            const res = candidates.filter(c => (c.name || '').toLowerCase().includes(term));
            renderSearchStudents(res);
        } else {
            header.innerHTML = '<tr><th>Role</th><th>Status</th><th>Applications</th></tr>';
            const res = Object.entries(rolesMeta).filter(([r]) => r.toLowerCase().includes(term));
            renderSearchRoles(res);
        }
    }

    studentBtn.addEventListener('click', () => {
        isSearchByStudent = true;
        searchInput.placeholder = 'Search for a student';
        studentBtn.classList.add('active');
        roleBtn.classList.remove('active');
        handleSearch();
    });
    roleBtn.addEventListener('click', () => {
        isSearchByStudent = false;
        searchInput.placeholder = 'Search for a role';
        roleBtn.classList.add('active');
        studentBtn.classList.remove('active');
        handleSearch();
    });
    searchInput.addEventListener('input', handleSearch);

    handleSearch();
}

/* ==============================
   Candidate Profile + Notes + Quick Summary
   ============================== */
window.viewProfile = async function (candidateId) {
    const ref = doc(db, `artifacts/${appId}/public/data/students`, candidateId);
    const docSnap = await getDoc(ref);
    if (!docSnap.exists()) {
        showNotification('Student not found.', 'error');
        return;
    }
    currentCandidateId = candidateId;
    const c = docSnap.data();

    if (c.role) currentRole = c.role;
    const profileRoleBreadcrumb = document.getElementById('profileRoleBreadcrumb');
    if (profileRoleBreadcrumb) profileRoleBreadcrumb.textContent = currentRole;

    setText('profileTitle', `Student Profile: ${c.name}`);
    setText('candidateBreadcrumb', c.name);
    setText('candidateName', c.name);
    setText('candidateEmail', c.email);
    setText('candidatePhone', c.phone);
    setText('candidateLinkedIn', c.linkedin);

    if (!currentRoleCriteria) currentRoleCriteria = await getRoleCriteria(currentRole);
    const displayScore = computeCandidateScore(c);
    setText('candidateScore', displayScore);

    setText('candidateEducation', Array.isArray(c.education) ? c.education.join(', ') : c.education);
    setText('candidateSkills', Array.isArray(c.skills) ? c.skills.join(', ') : c.skills);
    setText('candidateExperience', c.experience);
    setText('candidateNotes', c.notes);
    setText('candidateQuickSummary', c.quickSummary || '');

    const quickSummaryTextarea = document.getElementById('quickSummaryTextarea');
    if (quickSummaryTextarea) quickSummaryTextarea.value = c.quickSummary || '';

    showScreen('profileScreen');
};

function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value || '';
}

document.getElementById('profileRoleBreadcrumb')?.addEventListener('click', e => {
    e.preventDefault();
    if (currentRole) goToCandidates(currentRole);
});

window.advanceCandidate = async function () {
    if (!currentCandidateId) return showNotification('No candidate selected.', 'error');
    try {
        await updateDoc(doc(db, `artifacts/${appId}/public/data/students`, currentCandidateId), { status: 'Advanced' });
        showNotification('Candidate advanced to next stage!', 'success');
        setTimeout(() => goToCandidates(currentRole), 800);
    } catch (e) {
        console.error(e);
        showNotification(`Error advancing candidate: ${e.message}`, 'error');
    }
};

window.rejectCandidate = async function () {
    if (!currentCandidateId) return showNotification('No candidate selected.', 'error');
    try {
        await updateDoc(doc(db, `artifacts/${appId}/public/data/students`, currentCandidateId), { status: 'Rejected' });
        showNotification('Candidate rejected and moved to rejected pool', 'info');
        setTimeout(() => goToCandidates(currentRole), 800);
    } catch (e) {
        console.error(e);
        showNotification(`Error rejecting candidate: ${e.message}`, 'error');
    }
};

window.addNotes = function () {
    const modal = document.getElementById('notesModal');
    if (modal) modal.style.display = 'flex';
};
window.closeModal = function () {
    const modal = document.getElementById('notesModal');
    if (modal) modal.style.display = 'none';
};
window.saveNotes = async function () {
    if (!currentCandidateId) { showNotification('No candidate selected.', 'error'); return closeModal(); }
    const notes = document.getElementById('notesTextarea')?.value ?? '';
    try {
        await updateDoc(doc(db, `artifacts/${appId}/public/data/students`, currentCandidateId), { notes });
        setText('candidateNotes', notes);
        showNotification('Notes saved successfully!', 'success');
    } catch (e) {
        console.error(e);
        showNotification(`Error saving notes: ${e.message}`, 'error');
    }
    closeModal();
};

window.editQuickSummary = function () {
    const modal = document.getElementById('quickSummaryModal');
    if (modal) modal.style.display = 'flex';
    document.getElementById('quickSummaryTextarea')?.focus();
};
window.closeQuickSummaryModal = function () {
    const modal = document.getElementById('quickSummaryModal');
    if (modal) modal.style.display = 'none';
};
window.saveQuickSummary = async function () {
    if (!currentCandidateId) return showNotification('No candidate selected.', 'error');
    const newSummary = document.getElementById('quickSummaryTextarea')?.value ?? '';
    try {
        await updateDoc(doc(db, `artifacts/${appId}/public/data/students`, currentCandidateId), { quickSummary: newSummary });
        setText('candidateQuickSummary', newSummary);
        const idx = candidates.findIndex(x => x.id === currentCandidateId);
        if (idx >= 0) candidates[idx].quickSummary = newSummary;
        showNotification('Quick summary saved.', 'success');
    } catch (e) {
        console.error(e);
        showNotification(`Error saving summary: ${e.message}`, 'error');
    }
    closeQuickSummaryModal();
};

/* ==============================
   Create new role
   ============================== */
window.createNewRole = async function () {
    try {
        if (!studentsCollection) {
            showNotification('Database not ready yet. Please wait a moment.', 'error');
            return;
        }

        const roleName = prompt('Enter the name for the new role:');
        if (!roleName || !roleName.trim()) return;

        await addDoc(studentsCollection, {
            name: 'Placeholder',
            email: '',
            phone: '',
            linkedin: '',
            role: roleName.trim(),
            roleStatus: 'Active',
            score: 0,
            status: 'Active'
        });

        rolesMeta[roleName.trim()] = { status: 'Active', count: 1 };
        showNotification(`Role '${roleName.trim()}' created.`, 'success');
        await loadRolesMeta();
        renderJobsGrid();
    } catch (e) {
        console.error(e);
        showNotification(`Error creating role: ${e.message}`, 'error');
    }
};

/* ==============================
   Kick off
   ============================== */
document.addEventListener('DOMContentLoaded', () => {
    initFirebase();   // ✅ single clean entry point
});
