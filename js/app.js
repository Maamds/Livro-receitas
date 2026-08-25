/* ============================================================
   TASKFLOW — app.js
   ============================================================ */

'use strict';

// ================================================================
// STATE
// ================================================================
const State = {
  tasks:        [],
  members:      [],
  notes:        [],
  activeNoteId: null,
  settings: { theme: 'light' },
  filters:  { priority: 'all', member: 'all', search: '' },
  editingTaskId: null,
  sortInstances: []
};

const MEMBER_COLORS = [
  '#3b82f6','#ef4444','#22c55e','#f59e0b','#8b5cf6',
  '#ec4899','#14b8a6','#f97316','#6366f1','#84cc16'
];

// ================================================================
// STORAGE
// ================================================================
function save() {
  try {
    localStorage.setItem('tf_tasks',   JSON.stringify(State.tasks));
    localStorage.setItem('tf_members', JSON.stringify(State.members));
    localStorage.setItem('tf_notes',   JSON.stringify(State.notes));
    localStorage.setItem('tf_settings',JSON.stringify(State.settings));
  } catch(e) { console.warn('Storage error', e); }
}

function load() {
  try {
    State.tasks    = JSON.parse(localStorage.getItem('tf_tasks')    || '[]');
    State.members  = JSON.parse(localStorage.getItem('tf_members')  || '[]');
    State.notes    = JSON.parse(localStorage.getItem('tf_notes')    || '[]');
    const s        = JSON.parse(localStorage.getItem('tf_settings') || '{}');
    State.settings = Object.assign(State.settings, s);
  } catch(e) { console.warn('Load error', e); }
}

// ================================================================
// HELPERS
// ================================================================
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function esc(str) {
  const d = document.createElement('div');
  d.textContent = String(str || '');
  return d.innerHTML;
}

function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('pt-BR',
    { day:'2-digit', month:'2-digit', year:'numeric' });
}

function fmtDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('pt-BR',
    { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' });
}

function parseTags(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  return v.split(',').map(t => t.trim()).filter(Boolean);
}

function isOverdue(task) {
  if (!task.dueDate || task.status === 'done') return false;
  return new Date(task.dueDate) < new Date();
}

function getMember(id) {
  return State.members.find(m => m.id === id);
}

function initials(name) {
  return (name || '').split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

// ================================================================
// TASK CRUD
// ================================================================
function createTask(data) {
  const task = {
    id:          uid(),
    title:       (data.title || '').trim(),
    description: data.description || '',
    responsible: data.responsible || [],
    priority:    data.priority    || 'medium',
    method:      data.method      || 'manual',
    urgent:      !!data.urgent,
    important:   !!data.important,
    moscow:      data.moscow      || 'must',
    status:      data.status      || 'todo',
    tags:        parseTags(data.tags),
    dueDate:     data.dueDate     || null,
    createdAt:   new Date().toISOString(),
    completedAt: null
  };
  if (task.status === 'done') task.completedAt = new Date().toISOString();
  State.tasks.unshift(task);
  save();
  return task;
}

function updateTask(id, data) {
  const i = State.tasks.findIndex(t => t.id === id);
  if (i < 0) return null;
  const old = State.tasks[i];
  const wasComplete = old.status === 'done';
  const isComplete  = data.status === 'done';
  State.tasks[i] = Object.assign({}, old, data, {
    id:          old.id,
    createdAt:   old.createdAt,
    tags:        parseTags(data.tags),
    completedAt: isComplete
      ? (wasComplete ? old.completedAt : new Date().toISOString())
      : null
  });
  save();
  return State.tasks[i];
}

function deleteTask(id) {
  State.tasks = State.tasks.filter(t => t.id !== id);
  save();
}

function moveTask(id, newStatus) {
  const t = State.tasks.find(t => t.id === id);
  if (!t) return;
  t.status = newStatus;
  if (newStatus === 'done' && !t.completedAt) t.completedAt = new Date().toISOString();
  if (newStatus !== 'done') t.completedAt = null;
  save();
}

// ================================================================
// MEMBER CRUD
// ================================================================
function createMember(data) {
  const m = {
    id:    uid(),
    name:  (data.name || '').trim(),
    role:  data.role  || '',
    color: data.color || MEMBER_COLORS[State.members.length % MEMBER_COLORS.length]
  };
  State.members.push(m);
  save();
  return m;
}

function deleteMember(id) {
  State.members = State.members.filter(m => m.id !== id);
  State.tasks.forEach(t => { t.responsible = t.responsible.filter(r => r !== id); });
  save();
}

// ================================================================
// EISENHOWER
// ================================================================
function quadrant(task) {
  if  (task.urgent && task.important)  return 'q1';
  if  (!task.urgent && task.important) return 'q2';
  if  (task.urgent && !task.important) return 'q3';
  return 'q4';
}

function eisenhowerLabel(task) {
  const map = {
    q1: { text:'Faça Agora',  color:'#ef4444' },
    q2: { text:'Agende',      color:'#3b82f6' },
    q3: { text:'Delegue',     color:'#f59e0b' },
    q4: { text:'Elimine',     color:'#6b7280' }
  };
  return map[quadrant(task)];
}

function moscowLabel(v) {
  const map = {
    must:   { text:'Must Have',    color:'#ef4444' },
    should: { text:'Should Have',  color:'#f59e0b' },
    could:  { text:'Could Have',   color:'#3b82f6' },
    wont:   { text:"Won't Have",   color:'#6b7280' }
  };
  return map[v] || map.must;
}

// ================================================================
// FILTERED TASKS
// ================================================================
function filteredTasks() {
  const f = State.filters;
  return State.tasks.filter(t => {
    if (f.priority !== 'all' && t.priority !== f.priority) return false;
    if (f.member   !== 'all' && !t.responsible.includes(f.member)) return false;
    if (f.search) {
      const q = f.search.toLowerCase();
      if (!t.title.toLowerCase().includes(q) &&
          !t.description.toLowerCase().includes(q)) return false;
    }
    return true;
  });
}

// ================================================================
// RENDER: BOARD
// ================================================================
function renderBoard() {
  const tasks = filteredTasks();
  ['todo','inprogress','done'].forEach(status => {
    const list  = document.getElementById(`list-${status}`);
    const count = document.getElementById(`count-${status}`);
    if (!list) return;
    const bucket = tasks.filter(t => t.status === status);
    count.textContent = State.tasks.filter(t => t.status === status).length;
    list.innerHTML = '';
    if (bucket.length === 0) {
      list.innerHTML = `<div class="empty-state">
        <div class="empty-icon">📋</div>
        <div class="empty-text">Nenhuma tarefa</div>
      </div>`;
    } else {
      bucket.forEach(t => list.appendChild(makeCard(t)));
    }
  });
}

function makeCard(task) {
  const card = document.createElement('div');
  card.className = 'task-card';
  card.dataset.taskId  = task.id;
  card.dataset.priority= task.priority;

  const overdue = isOverdue(task);

  // Method badge
  let methodBadge = '';
  if (task.method === 'eisenhower') {
    const lbl = eisenhowerLabel(task);
    methodBadge = `<span class="badge" style="background:${lbl.color}22;color:${lbl.color}">${esc(lbl.text)}</span>`;
  } else if (task.method === 'moscow') {
    const lbl = moscowLabel(task.moscow);
    methodBadge = `<span class="badge" style="background:${lbl.color}22;color:${lbl.color}">${esc(lbl.text)}</span>`;
  }

  // Priority badge
  const plabels = { high:'Alta', medium:'Média', low:'Baixa' };
  const priBadge = `<span class="badge badge-priority-${task.priority}">${plabels[task.priority]||'Média'}</span>`;

  // Tags
  const tagBadges = task.tags.map(tag =>
    `<span class="badge badge-tag">${esc(tag)}</span>`).join('');

  // Avatars
  const avatars = task.responsible.map(id => {
    const m = getMember(id);
    return m ? `<div class="member-avatar" style="background:${m.color}" title="${esc(m.name)}">${initials(m.name)}</div>` : '';
  }).join('');

  // Dates line
  let dates = `<span>📅 Criado: ${fmtDate(task.createdAt)}</span>`;
  if (task.dueDate) {
    dates += `<span class="${overdue?'overdue':''}">⏰ Vence: ${fmtDate(task.dueDate)}${overdue?' ⚠️':''}</span>`;
  }
  if (task.completedAt) {
    dates += `<span>✅ Concluído: ${fmtDate(task.completedAt)}</span>`;
  }

  card.innerHTML = `
    <div class="task-priority-bar"></div>
    <div class="task-header">
      <div class="task-title">${esc(task.title)}</div>
      <div class="task-actions">
        <button class="btn-icon" title="Editar" data-edit="${task.id}">✏️</button>
        <button class="btn-icon" title="Excluir" data-del="${task.id}">🗑️</button>
      </div>
    </div>
    ${task.description ? `<div class="task-description">${esc(task.description)}</div>` : ''}
    <div class="task-meta">
      ${priBadge}
      ${methodBadge}
      ${tagBadges}
      ${avatars ? `<div class="member-avatars">${avatars}</div>` : ''}
    </div>
    <div class="task-dates">${dates}</div>`;

  card.querySelector('[data-edit]').addEventListener('click', e => {
    e.stopPropagation();
    openTaskModal(task.id);
  });
  card.querySelector('[data-del]').addEventListener('click', e => {
    e.stopPropagation();
    if (!confirm(`Excluir "${task.title}"?`)) return;
    deleteTask(task.id);
    renderBoard();
    updateDashboard();
    showToast('Tarefa excluída');
  });

  return card;
}

// ================================================================
// RENDER: EISENHOWER
// ================================================================
function renderEisenhower() {
  const quadrants = { q1:[], q2:[], q3:[], q4:[] };
  State.tasks
    .filter(t => t.method === 'eisenhower')
    .forEach(t => quadrants[quadrant(t)].push(t));

  ['q1','q2','q3','q4'].forEach(q => {
    const el = document.getElementById(`qtasks-${q}`);
    if (!el) return;
    el.innerHTML = '';
    if (!quadrants[q].length) {
      el.innerHTML = '<div class="empty-state"><div class="empty-text">Sem tarefas</div></div>';
      return;
    }
    quadrants[q].forEach(task => {
      const item = document.createElement('div');
      item.className = `quadrant-task-mini ${q}`;
      const done = task.status === 'done' ? '✅ ' : '';
      item.innerHTML = `
        <span>${done}${esc(task.title)}</span>
        <div style="display:flex;gap:4px;flex-shrink:0">
          <button class="btn-icon" style="width:24px;height:24px;font-size:.8rem" data-edit="${task.id}" title="Editar">✏️</button>
          <button class="btn-icon" style="width:24px;height:24px;font-size:.8rem" data-del="${task.id}"  title="Excluir">🗑️</button>
        </div>`;
      item.querySelector('[data-edit]').addEventListener('click', () => openTaskModal(task.id));
      item.querySelector('[data-del]').addEventListener('click', () => {
        if (!confirm(`Excluir "${task.title}"?`)) return;
        deleteTask(task.id);
        renderEisenhower();
        updateDashboard();
      });
      el.appendChild(item);
    });
  });
}

// ================================================================
// DRAG AND DROP (SortableJS)
// ================================================================
function setupDragDrop() {
  if (typeof Sortable === 'undefined') return;
  State.sortInstances.forEach(s => s.destroy());
  State.sortInstances = [];

  ['todo','inprogress','done'].forEach(status => {
    const list = document.getElementById(`list-${status}`);
    if (!list) return;
    const inst = Sortable.create(list, {
      group:       'tasks',
      animation:   150,
      ghostClass:  'sortable-ghost',
      chosenClass: 'sortable-chosen',
      dragClass:   'sortable-drag',
      onEnd(evt) {
        const id = evt.item.dataset.taskId;
        const col = evt.to.closest('[data-status]');
        if (id && col) {
          moveTask(id, col.dataset.status);
          renderBoard();
          updateDashboard();
        }
      }
    });
    State.sortInstances.push(inst);
  });
}

// ================================================================
// MODAL: TASK
// ================================================================
let selectedMembers = [];

function openTaskModal(taskId) {
  State.editingTaskId = taskId || null;
  const modal = document.getElementById('modal-task');
  const form  = document.getElementById('form-task');
  const mtitle = document.getElementById('modal-task-title');

  form.reset();
  selectedMembers = [];

  if (taskId) {
    const task = State.tasks.find(t => t.id === taskId);
    if (!task) return;
    mtitle.textContent = 'Editar Tarefa';
    form.querySelector('[name=task-title]').value       = task.title;
    form.querySelector('[name=task-description]').value = task.description;
    form.querySelector('[name=task-status]').value      = task.status;
    form.querySelector('[name=task-priority]').value    = task.priority;
    form.querySelector('[name=task-due-date]').value    = task.dueDate || '';
    form.querySelector('[name=task-tags]').value        = task.tags.join(', ');
    form.querySelector('[name=task-moscow]').value      = task.moscow;
    form.querySelector('[name=task-urgent]').checked    = task.urgent;
    form.querySelector('[name=task-important]').checked = task.important;
    document.getElementById('task-method-input').value = task.method;
    document.getElementById('created-at-display').textContent = fmtDateTime(task.createdAt);
    setMethodTab(task.method);
    selectedMembers = [...task.responsible];
    syncUrgentCard();
    syncImportantCard();
    updateEisenhowerResult();
  } else {
    mtitle.textContent = 'Nova Tarefa';
    document.getElementById('created-at-display').textContent = fmtDateTime(new Date());
    setMethodTab('manual');
  }

  renderMemberPills();
  modal.classList.add('open');
  form.querySelector('[name=task-title]').focus();
}

function closeTaskModal() {
  document.getElementById('modal-task').classList.remove('open');
  State.editingTaskId = null;
}

function setMethodTab(method) {
  document.querySelectorAll('.method-tab').forEach(t => t.classList.toggle('active', t.dataset.method === method));
  document.querySelectorAll('.method-panel').forEach(p => p.classList.toggle('active', p.id === `panel-${method}`));
  document.getElementById('task-method-input').value = method;
}

function syncUrgentCard() {
  const checked = document.getElementById('inp-urgent').checked;
  document.getElementById('toggle-urgent').classList.toggle('urgent-checked', checked);
  updateEisenhowerResult();
}

function syncImportantCard() {
  const checked = document.getElementById('inp-important').checked;
  document.getElementById('toggle-important').classList.toggle('important-checked', checked);
  updateEisenhowerResult();
}

function updateEisenhowerResult() {
  const u = document.getElementById('inp-urgent')?.checked;
  const i = document.getElementById('inp-important')?.checked;
  const el = document.getElementById('eisenhower-result');
  if (!el) return;

  const configs = {
    q1: { text:'🔴 Q1: Faça Agora — Urgente e Importante',        color:'#ef4444', bg:'#fef2f2' },
    q2: { text:'🔵 Q2: Agende — Importante, não urgente',          color:'#3b82f6', bg:'#eff6ff' },
    q3: { text:'🟡 Q3: Delegue — Urgente, mas não importante',     color:'#f59e0b', bg:'#fffbeb' },
    q4: { text:'⚫ Q4: Elimine — Não urgente e não importante',    color:'#6b7280', bg:'#f9fafb' }
  };

  let q;
  if (u && i)   q = 'q1';
  else if (i)   q = 'q2';
  else if (u)   q = 'q3';
  else          q = 'q4';

  const c = configs[q];
  el.textContent       = c.text;
  el.style.background  = c.bg;
  el.style.color       = c.color;
  el.style.borderColor = c.color + '55';
}

function renderMemberPills() {
  const container = document.getElementById('member-selector');
  if (!container) return;

  if (!State.members.length) {
    container.innerHTML = `<p class="no-members-hint">Nenhum membro cadastrado.
      <button type="button" onclick="openTeamModal()">Adicionar equipe →</button></p>`;
    return;
  }

  container.innerHTML = '<div class="member-pills">' +
    State.members.map(m => `
      <button type="button"
        class="member-pill ${selectedMembers.includes(m.id)?'selected':''}"
        onclick="toggleMember('${m.id}')">
        <div class="member-pill-avatar" style="background:${m.color}">${initials(m.name)}</div>
        ${esc(m.name)}
      </button>`).join('') + '</div>';
}

function toggleMember(id) {
  const i = selectedMembers.indexOf(id);
  if (i < 0) selectedMembers.push(id);
  else selectedMembers.splice(i, 1);
  renderMemberPills();
}

function handleTaskSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const data = {
    title:       form.querySelector('[name=task-title]').value,
    description: form.querySelector('[name=task-description]').value,
    status:      form.querySelector('[name=task-status]').value,
    priority:    form.querySelector('[name=task-priority]').value,
    dueDate:     form.querySelector('[name=task-due-date]').value || null,
    tags:        form.querySelector('[name=task-tags]').value,
    method:      document.getElementById('task-method-input').value,
    urgent:      form.querySelector('[name=task-urgent]').checked,
    important:   form.querySelector('[name=task-important]').checked,
    moscow:      form.querySelector('[name=task-moscow]').value,
    responsible: [...selectedMembers]
  };

  if (!data.title.trim()) { alert('O título é obrigatório'); return; }

  if (State.editingTaskId) {
    updateTask(State.editingTaskId, data);
    showToast('Tarefa atualizada ✓');
  } else {
    createTask(data);
    showToast('Tarefa criada ✓');
  }

  closeTaskModal();
  renderBoard();
  renderEisenhower();
  updateDashboard();
}

// ================================================================
// MODAL: TEAM
// ================================================================
function openTeamModal() {
  renderTeamList();
  document.getElementById('modal-team').classList.add('open');
}

function renderTeamList() {
  const list = document.getElementById('team-list');
  if (!list) return;

  if (!State.members.length) {
    list.innerHTML = '<div class="empty-state"><div class="empty-icon">👥</div><div class="empty-text">Nenhum membro</div></div>';
    return;
  }

  list.innerHTML = State.members.map(m => `
    <div class="team-member-row">
      <div class="member-avatar" style="background:${m.color};width:36px;height:36px;font-size:.75rem">${initials(m.name)}</div>
      <div class="team-member-info">
        <div class="team-member-name">${esc(m.name)}</div>
        <div class="team-member-role">${esc(m.role || '—')}</div>
      </div>
      <button class="btn-icon" onclick="confirmDeleteMember('${m.id}')" title="Remover">🗑️</button>
    </div>`).join('');
}

function confirmDeleteMember(id) {
  const m = getMember(id);
  if (!m || !confirm(`Remover ${m.name} da equipe?`)) return;
  deleteMember(id);
  renderTeamList();
  renderBoard();
  updateMemberFilter();
  showToast(`${m.name} removido`);
}

function handleAddMember(e) {
  e.preventDefault();
  const name = document.getElementById('new-member-name').value.trim();
  const role = document.getElementById('new-member-role').value.trim();
  if (!name) return;
  createMember({ name, role });
  e.target.reset();
  renderTeamList();
  updateMemberFilter();
  showToast(`${name} adicionado à equipe ✓`);
}

// ================================================================
// NOTES
// ================================================================
let noteTimer = null;

function renderNotesList() {
  const list = document.getElementById('notes-list');
  if (!list) return;

  if (!State.notes.length) {
    list.innerHTML = '<div class="empty-state"><div class="empty-icon">📝</div><div class="empty-text">Sem notas</div></div>';
    return;
  }

  list.innerHTML = State.notes.map(n => `
    <div class="note-item ${n.id === State.activeNoteId ? 'active' : ''}"
         onclick="loadNote('${n.id}')">
      <div class="note-item-title">${esc(n.title || 'Sem título')}</div>
      <div class="note-item-date">${fmtDate(n.updatedAt)}</div>
    </div>`).join('');
}

function loadNote(id) {
  const note = State.notes.find(n => n.id === id);
  if (!note) return;
  State.activeNoteId = id;
  document.getElementById('note-title-input').value = note.title || '';
  document.getElementById('notes-textarea').value   = note.content || '';
  updateCharCount();
  renderNotesList();
}

function createNote() {
  const note = { id: uid(), title: 'Nova Nota', content: '',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  State.notes.unshift(note);
  State.activeNoteId = note.id;
  save();
  renderNotesList();
  document.getElementById('note-title-input').value = note.title;
  document.getElementById('notes-textarea').value   = '';
  updateCharCount();
  document.getElementById('note-title-input').focus();
  document.getElementById('note-title-input').select();
}

function saveNote() {
  if (!State.activeNoteId) return;
  const note = State.notes.find(n => n.id === State.activeNoteId);
  if (!note) return;
  note.title     = document.getElementById('note-title-input').value || 'Sem título';
  note.content   = document.getElementById('notes-textarea').value;
  note.updatedAt = new Date().toISOString();
  save();
  renderNotesList();
  flashSaved();
}

function deleteNote() {
  if (!State.activeNoteId) return;
  const note = State.notes.find(n => n.id === State.activeNoteId);
  if (!note || !confirm(`Excluir a nota "${note.title}"?`)) return;
  State.notes = State.notes.filter(n => n.id !== State.activeNoteId);
  State.activeNoteId = null;
  save();
  document.getElementById('note-title-input').value = '';
  document.getElementById('notes-textarea').value   = '';
  updateCharCount();
  renderNotesList();
}

function updateCharCount() {
  const ta  = document.getElementById('notes-textarea');
  const el  = document.getElementById('notes-char-count');
  if (el && ta) el.textContent = `${ta.value.length} caracteres`;
}

function flashSaved() {
  const el = document.getElementById('notes-saved-indicator');
  if (!el) return;
  el.textContent = '✓ Salvo';
  el.style.opacity = '1';
  setTimeout(() => { el.style.opacity = '0.5'; }, 1500);
}

// ================================================================
// DASHBOARD
// ================================================================
const charts = {};

function updateDashboard() {
  const tasks = State.tasks;
  const total = tasks.length;

  const done       = tasks.filter(t => t.status === 'done').length;
  const inprogress = tasks.filter(t => t.status === 'inprogress').length;
  const overdue    = tasks.filter(t => isOverdue(t)).length;

  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('stat-total',      total);
  set('stat-done',       done);
  set('stat-inprogress', inprogress);
  set('stat-overdue',    overdue);

  const pct = v => `${total ? Math.round(v / total * 100) : 0}%`;
  const barSet = (id, w) => { const el = document.getElementById(id); if (el) el.style.width = w; };
  barSet('bar-done',       pct(done));
  barSet('bar-inprogress', pct(inprogress));
  barSet('bar-overdue',    pct(overdue));

  if (typeof Chart === 'undefined') return;

  const dark = document.documentElement.dataset.theme === 'dark';
  const gridC = dark ? '#334155' : '#e2e8f0';
  const textC = dark ? '#cbd5e1' : '#475569';
  const surfC = dark ? '#1e293b' : '#ffffff';

  const ttOpts = {
    backgroundColor: surfC,
    titleColor:  dark ? '#f8fafc' : '#0f172a',
    bodyColor:   textC,
    borderColor: gridC,
    borderWidth: 1,
    padding:     10,
    cornerRadius: 8
  };

  const legOpts = { labels: { color: textC, boxWidth: 12, padding: 14, font: { size: 12 } } };
  const scaleX = { grid: { color: gridC }, ticks: { color: textC } };
  const scaleY = { grid: { color: gridC }, ticks: { color: textC, stepSize: 1 }, beginAtZero: true };

  // Chart 1 — Status Donut
  const todo = tasks.filter(t => t.status === 'todo').length;
  mkChart('chart-status', {
    type: 'doughnut',
    data: {
      labels: ['A Fazer','Em Andamento','Concluído'],
      datasets: [{
        data: [todo, inprogress, done],
        backgroundColor: ['#6b7280','#f59e0b','#22c55e'],
        borderWidth: 2,
        borderColor: surfC
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      cutout: '62%',
      plugins: { legend: legOpts, tooltip: { ...ttOpts } }
    }
  });

  // Chart 2 — Priority Bar
  const ph = tasks.filter(t => t.priority === 'high').length;
  const pm = tasks.filter(t => t.priority === 'medium').length;
  const pl = tasks.filter(t => t.priority === 'low').length;
  mkChart('chart-priority', {
    type: 'bar',
    data: {
      labels: ['Alta','Média','Baixa'],
      datasets: [{
        data: [ph, pm, pl],
        backgroundColor: ['#ef4444','#f59e0b','#22c55e'],
        borderRadius: 6, borderWidth: 0
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { ...ttOpts } },
      scales: { x: scaleX, y: scaleY }
    }
  });

  // Chart 3 — By Member (horizontal)
  const mData = State.members.map(m => ({
    name:  m.name,
    color: m.color,
    total: tasks.filter(t => t.responsible.includes(m.id)).length,
    done:  tasks.filter(t => t.responsible.includes(m.id) && t.status === 'done').length
  })).filter(m => m.total > 0);

  mkChart('chart-members', {
    type: 'bar',
    data: {
      labels: mData.map(m => m.name),
      datasets: [
        { label: 'Total',      data: mData.map(m => m.total), backgroundColor: mData.map(m => m.color + '99'), borderColor: mData.map(m => m.color), borderWidth: 2, borderRadius: 4 },
        { label: 'Concluídas', data: mData.map(m => m.done),  backgroundColor: '#22c55e66',                    borderColor: '#22c55e',                 borderWidth: 2, borderRadius: 4 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      indexAxis: 'y',
      plugins: { legend: legOpts, tooltip: { ...ttOpts } },
      scales: {
        x: { ...scaleX, beginAtZero: true },
        y: { grid: { display: false }, ticks: { color: textC } }
      }
    }
  });

  // Chart 4 — Timeline (14 days)
  const today = new Date();
  const days  = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - (13 - i));
    return d;
  });
  const labels14   = days.map(d => d.toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit' }));
  const created14  = days.map(d => tasks.filter(t => t.createdAt   && t.createdAt.startsWith(d.toISOString().slice(0,10))).length);
  const completed14= days.map(d => tasks.filter(t => t.completedAt && t.completedAt.startsWith(d.toISOString().slice(0,10))).length);

  mkChart('chart-timeline', {
    type: 'line',
    data: {
      labels: labels14,
      datasets: [
        { label:'Criadas',    data: created14,   borderColor:'#3b82f6', backgroundColor:'#3b82f620', borderWidth:2, pointRadius:3, fill:true, tension:.4 },
        { label:'Concluídas', data: completed14, borderColor:'#22c55e', backgroundColor:'#22c55e20', borderWidth:2, pointRadius:3, fill:true, tension:.4 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: legOpts, tooltip: { ...ttOpts } },
      scales: {
        x: { ...scaleX, ticks: { ...scaleX.ticks, maxTicksLimit: 7 } },
        y: { ...scaleY }
      }
    }
  });
}

function mkChart(id, config) {
  const canvas = document.getElementById(id);
  if (!canvas) return;
  if (charts[id]) { charts[id].destroy(); }
  charts[id] = new Chart(canvas, config);
}

// ================================================================
// FILTERS
// ================================================================
function setupFilters() {
  const s = document.getElementById('filter-search');
  const p = document.getElementById('filter-priority');
  const m = document.getElementById('filter-member');

  if (s) s.addEventListener('input', e => { State.filters.search   = e.target.value; renderBoard(); });
  if (p) p.addEventListener('change',e => { State.filters.priority = e.target.value; renderBoard(); });
  if (m) m.addEventListener('change',e => { State.filters.member   = e.target.value; renderBoard(); });
}

function updateMemberFilter() {
  const el = document.getElementById('filter-member');
  if (!el) return;
  const cur = el.value;
  el.innerHTML = '<option value="all">Todos os responsáveis</option>' +
    State.members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  el.value = cur;
}

// ================================================================
// PRINT
// ================================================================
function printTasks() {
  const tasks = State.tasks;
  const slabels = { todo:'A Fazer', inprogress:'Em Andamento', done:'Concluído' };
  const plabels = { high:'Alta',    medium:'Média',             low:'Baixa' };
  const grouped = {
    todo:       tasks.filter(t => t.status === 'todo'),
    inprogress: tasks.filter(t => t.status === 'inprogress'),
    done:       tasks.filter(t => t.status === 'done')
  };

  const sectionHtml = (status, list) => {
    if (!list.length) return '';
    const colors = { todo:'#f3f4f6', inprogress:'#fffbeb', done:'#f0fdf4' };
    return `
      <div class="section">
        <div class="sec-title" style="background:${colors[status]}">
          ${slabels[status]} (${list.length})
        </div>
        <table>
          <thead><tr>
            <th>#</th><th>Título</th><th>Prioridade</th>
            <th>Responsáveis</th><th>Cadastrado em</th><th>Vencimento</th>
            ${status === 'done' ? '<th>Concluído em</th>' : ''}
          </tr></thead>
          <tbody>
            ${list.map((t, i) => {
              const members = t.responsible.map(id => getMember(id)?.name).filter(Boolean).join(', ');
              return `<tr>
                <td>${i+1}</td>
                <td>
                  <strong>${t.title}</strong>
                  ${t.description ? `<br><small>${t.description.slice(0,120)}</small>` : ''}
                  ${t.tags.length ? `<br><small style="color:#888">#${t.tags.join(' #')}</small>` : ''}
                </td>
                <td class="p-${t.priority}">${plabels[t.priority]||'—'}</td>
                <td>${members || '—'}</td>
                <td>${fmtDate(t.createdAt)}</td>
                <td>${t.dueDate ? fmtDate(t.dueDate) : '—'}${isOverdue(t)?' ⚠️':''}</td>
                ${status === 'done' ? `<td>${fmtDate(t.completedAt)}</td>` : ''}
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
  };

  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) { alert('Permita pop-ups para imprimir'); return; }

  win.document.write(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<title>Tarefas — ${fmtDate(new Date())}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,sans-serif;padding:24px;font-size:12px;color:#111}
h1{font-size:20px;margin-bottom:4px}
.sub{color:#666;margin-bottom:24px;font-size:11px}
.section{margin-bottom:28px}
.sec-title{font-size:13px;font-weight:700;padding:7px 12px;border-radius:4px;margin-bottom:8px;border:1px solid #ddd}
table{width:100%;border-collapse:collapse}
th{background:#f9fafb;padding:7px 10px;text-align:left;font-size:11px;border:1px solid #e5e7eb}
td{padding:7px 10px;border:1px solid #e5e7eb;vertical-align:top}
tr:nth-child(even) td{background:#fafafa}
.p-high{color:#ef4444;font-weight:700}.p-medium{color:#d97706;font-weight:700}.p-low{color:#16a34a;font-weight:700}
small{color:#555;font-size:11px}
.footer{margin-top:32px;border-top:1px solid #eee;padding-top:10px;color:#aaa;font-size:10px;text-align:center}
@media print{@page{margin:10mm}}
</style></head><body>
<h1>📋 Lista de Tarefas</h1>
<div class="sub">Gerado em ${fmtDateTime(new Date())} · Total: ${tasks.length} tarefas</div>
${sectionHtml('todo',       grouped.todo)}
${sectionHtml('inprogress', grouped.inprogress)}
${sectionHtml('done',       grouped.done)}
<div class="footer">TaskFlow — Gerenciador de Tarefas</div>
<script>window.onload=()=>{window.print();}<\/script>
</body></html>`);
  win.document.close();
}

// ================================================================
// QR CODE
// ================================================================
function openQrModal() {
  const url  = window.location.href;
  const cont = document.getElementById('qr-canvas-container');
  const disp = document.getElementById('qr-url-display');
  if (disp) disp.textContent = url;
  if (cont) {
    cont.innerHTML = '';
    if (typeof QRCode !== 'undefined') {
      try {
        new QRCode(cont, { text: url, width: 180, height: 180,
          colorDark:'#000000', colorLight:'#ffffff',
          correctLevel: QRCode.CorrectLevel.M });
      } catch(e) { cont.textContent = url; }
    } else {
      cont.innerHTML = `<div style="font-size:.8rem;color:#666;padding:20px;text-align:center">Biblioteca QR não carregou.<br>URL: ${esc(url)}</div>`;
    }
  }
  document.getElementById('modal-qr').classList.add('open');
}

// ================================================================
// TOAST
// ================================================================
function showToast(msg, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity .3s';
    setTimeout(() => toast.remove(), 320);
  }, 2800);
}

// ================================================================
// THEME
// ================================================================
function toggleTheme() {
  const html  = document.documentElement;
  const isDark = html.dataset.theme === 'dark';
  const theme  = isDark ? 'light' : 'dark';
  html.dataset.theme = theme;
  State.settings.theme = theme;
  document.getElementById('btn-theme').textContent = theme === 'dark' ? '☀️' : '🌙';
  save();
  updateDashboard();
}

// ================================================================
// VIEW SWITCHING
// ================================================================
function switchView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(`view-${name}`)?.classList.add('active');
  document.querySelector(`.nav-btn[data-view="${name}"]`)?.classList.add('active');
  if (name === 'dashboard')  updateDashboard();
  if (name === 'eisenhower') renderEisenhower();
  if (name === 'notes')      renderNotesList();
  if (name === 'board')      renderBoard();
}

// ================================================================
// CLOSE MODALS HELPER
// ================================================================
function closeAllModals() {
  document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('open'));
}

// ================================================================
// INIT
// ================================================================
document.addEventListener('DOMContentLoaded', () => {
  load();

  // Theme
  if (State.settings.theme === 'dark') {
    document.documentElement.dataset.theme = 'dark';
    document.getElementById('btn-theme').textContent = '☀️';
  }

  // Initial render
  renderBoard();
  updateDashboard();
  setupDragDrop();
  setupFilters();
  updateMemberFilter();

  // Nav
  document.querySelectorAll('.nav-btn').forEach(b =>
    b.addEventListener('click', () => switchView(b.dataset.view)));

  // Header actions
  document.getElementById('btn-theme').addEventListener('click', toggleTheme);
  document.getElementById('btn-print').addEventListener('click', printTasks);
  document.getElementById('btn-qr').addEventListener('click', openQrModal);
  document.getElementById('btn-team').addEventListener('click', openTeamModal);

  // New task buttons
  document.querySelectorAll('.btn-new-task').forEach(b =>
    b.addEventListener('click', () => openTaskModal(null)));

  // Task form
  document.getElementById('form-task').addEventListener('submit', handleTaskSubmit);

  // Method tabs
  document.querySelectorAll('.method-tab').forEach(tab =>
    tab.addEventListener('click', () => setMethodTab(tab.dataset.method)));

  // Eisenhower checkboxes
  document.getElementById('inp-urgent')?.addEventListener('change', syncUrgentCard);
  document.getElementById('inp-important')?.addEventListener('change', syncImportantCard);

  // Close modals
  document.querySelectorAll('[data-close-modal]').forEach(btn =>
    btn.addEventListener('click', closeAllModals));

  document.querySelectorAll('.modal-overlay').forEach(modal =>
    modal.addEventListener('click', e => { if (e.target === modal) closeAllModals(); }));

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeAllModals();
  });

  // Team form
  document.getElementById('form-add-member')?.addEventListener('submit', handleAddMember);

  // Notes
  document.getElementById('btn-new-note')?.addEventListener('click', createNote);
  document.getElementById('btn-save-note')?.addEventListener('click', () => { saveNote(); showToast('Nota salva ✓'); });
  document.getElementById('btn-delete-note')?.addEventListener('click', deleteNote);

  const ta = document.getElementById('notes-textarea');
  if (ta) {
    ta.addEventListener('input', () => {
      updateCharCount();
      clearTimeout(noteTimer);
      noteTimer = setTimeout(() => { saveNote(); }, 1200);
    });
  }

  const ti = document.getElementById('note-title-input');
  if (ti) {
    ti.addEventListener('input', () => {
      clearTimeout(noteTimer);
      noteTimer = setTimeout(() => { saveNote(); }, 1200);
    });
  }

  // Copy URL button in QR modal
  document.getElementById('btn-copy-url')?.addEventListener('click', () => {
    navigator.clipboard.writeText(window.location.href)
      .then(() => showToast('URL copiada ✓'))
      .catch(() => showToast('Não foi possível copiar', 'error'));
  });

  // Initial notes
  if (!State.notes.length) {
    createNote();
  } else {
    State.activeNoteId = State.notes[0].id;
    loadNote(State.activeNoteId);
    renderNotesList();
  }

  // Service Worker (PWA)
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
});
