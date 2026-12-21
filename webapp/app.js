const tg = window.Telegram?.WebApp;
const STORAGE_KEY = 'betterlife-habits-v2';
const EMOJIS = ['✨','💧','🚶','📖','🌿','🧘','💪','🌙','☀️','🎯','🫶','✍️'];
const defaults = [
  { id:'water', emoji:'💧', name:'Стакан воды после пробуждения', category:'Забота о себе' },
  { id:'move', emoji:'🚶', name:'Немного пройтись', category:'Движение' },
  { id:'read', emoji:'📖', name:'Почитать хотя бы 10 минут', category:'Развитие' },
  { id:'sleep', emoji:'🌙', name:'Отложить телефон перед сном', category:'Мой ритм' },
];
const dayKey = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const today = dayKey(new Date());
let state = loadState();
let selectedDate = today;
let editingId = null;
let toastTimer;
const $ = s => document.querySelector(s);

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved?.habits && saved?.completed) return { habits:saved.habits, completed:saved.completed, streak:saved.streak||0, lastDone:saved.lastDone||null };
  } catch {}
  return { habits:defaults, completed:{}, streak:0, lastDone:null };
}
function save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { showToast('Не удалось сохранить данные'); } }
function dayLabel(date, options={weekday:'short'}) { return new Intl.DateTimeFormat('ru-RU',options).format(date); }
function getDone(key) { return new Set(state.completed[key] || []); }
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function getStreak() {
  let cursor = new Date();
  let key = dayKey(cursor);
  if (!getDone(key).size) { cursor.setDate(cursor.getDate()-1); key = dayKey(cursor); }
  let count=0;
  while (getDone(key).size && state.habits.length && [...getDone(key)].filter(id=>state.habits.some(h=>h.id===id)).length >= state.habits.length) { count++; cursor.setDate(cursor.getDate()-1); key=dayKey(cursor); }
  return count;
}
function renderWeek() {
  const strip=$('#weekStrip'); strip.innerHTML='';
  for(let offset=-3; offset<=3; offset++) {
    const date=new Date(); date.setDate(date.getDate()+offset); const key=dayKey(date);
    const btn=document.createElement('button'); btn.className=`day-chip${key===selectedDate?' selected':''}${key===today?' current':''}`; btn.type='button';
    const completed=getDone(key).size; const all=state.habits.length && completed>=state.habits.length;
    btn.innerHTML=`<span class="day-name">${key===today?'СЕГ':dayLabel(date).replace('.','').toUpperCase()}</span><span class="day-number">${date.getDate()}</span><span class="day-dot ${all?'complete':''}">${all?'✓':''}</span>`;
    btn.addEventListener('click',()=>{selectedDate=key;render();}); strip.append(btn);
  }
  $('#heroDate').textContent=dayLabel(new Date(`${selectedDate}T12:00:00`),{day:'numeric',month:'long'});
}
function habitCard(habit, key, manageable=false) {
  const done=getDone(key).has(habit.id);
  const el=document.createElement('article'); el.className=`habit-card${done?' done':''}`;
  el.innerHTML=`<button class="habit-toggle" type="button" data-toggle="${escapeHtml(habit.id)}" aria-pressed="${done}" aria-label="${done?'Снять отметку':'Отметить'}: ${escapeHtml(habit.name)}"><span class="habit-icon">${escapeHtml(habit.emoji)}</span><span class="habit-copy"><b>${escapeHtml(habit.name)}</b><small>${escapeHtml(habit.category||'Мой ритм')}</small></span><span class="checkmark">${done?'✓':''}</span></button>${manageable?`<button class="more-button" type="button" data-edit="${escapeHtml(habit.id)}" aria-label="Изменить привычку">···</button>`:''}`;
  return el;
}
function renderToday() {
  const host=$('#todayHabitList'); host.innerHTML='';
  if(!state.habits.length){host.innerHTML='<div class="empty-state"><span>🌱</span><b>Твой план пока пустой</b><p>Добавь простую привычку — и начни с неё.</p><button type="button" class="empty-add" data-add>Создать привычку <span>＋</span></button></div>';}
  state.habits.forEach(h=>host.append(habitCard(h,selectedDate)));
  const done=getDone(selectedDate); const count=[...done].filter(id=>state.habits.some(h=>h.id===id)).length; const total=state.habits.length; const percent=total?Math.round(count/total*100):0;
  $('#doneCount').textContent=count; $('#totalCount').textContent=total; $('#progressPercent').textContent=`${percent}%`; $('#progressRing').style.setProperty('--progress',`${percent*3.6}deg`);
  $('#progressHint').textContent=percent===100&&total?'День собран. Ты это сделал.':count?`${total-count} ${plural(total-count,'привычка','привычки','привычек')} осталось на сегодня`:'Всё начинается с одного раза';
  $('#motivation').textContent=count===0?'Можно начать прямо сейчас':percent===100?'Ты отлично позаботился о себе':'Продолжай в своём ритме'; $('#streakCount').textContent=getStreak();
  $('#welcomeTitle').innerHTML=`Привет, <span>${escapeHtml(tg?.initDataUnsafe?.user?.first_name||'ты')}.</span>`;
}
function renderManage() {
  const host=$('#manageHabitList'); host.innerHTML=''; $('#manageCount').textContent=`${state.habits.length} ${plural(state.habits.length,'привычка','привычки','привычек')}`;
  if(!state.habits.length){host.innerHTML='<div class="empty-state"><span>✨</span><b>Здесь скоро появятся твои привычки</b><p>Добавь первую — маленький старт тоже считается.</p><button class="empty-add" data-add>Добавить привычку <span>＋</span></button></div>';return;}
  state.habits.forEach(h=>host.append(habitCard(h,today,true)));
}
function renderStats() {
  const days=[]; let weekDone=0, possible=0;
  for(let offset=6;offset>=0;offset--){const d=new Date();d.setDate(d.getDate()-offset);const key=dayKey(d);const done=[...getDone(key)].filter(id=>state.habits.some(h=>h.id===id)).length;days.push({date:d,key,done});weekDone+=done;possible+=state.habits.length;}
  $('#weekDone').textContent=weekDone; $('#weekRate').textContent=`${possible?Math.round(weekDone/possible*100):0}%`;
  const chart=$('#weekChart');chart.innerHTML='';const max=Math.max(1,...days.map(x=>x.done));
  days.forEach(({date,done,key})=>{const col=document.createElement('div');col.className='chart-column';const height=done?Math.max(12,done/max*68):4;col.innerHTML=`<div class="chart-value">${done||''}</div><div class="chart-track"><i class="chart-bar${key===today?' today-bar':''}" style="height:${height}px"></i></div><span>${dayLabel(date).replace('.','').slice(0,2)}</span>`;chart.append(col);});
  $('#bestStreak').textContent=getStreak(); $('#allTimeDone').textContent=Object.values(state.completed).reduce((n,a)=>n+a.length,0);
  const history=$('#historyList');history.innerHTML='';
  days.slice().reverse().forEach(({date,key,done})=>{const row=document.createElement('div');row.className='history-row';row.innerHTML=`<span class="history-date">${key===today?'Сегодня':dayLabel(date,{day:'numeric',month:'long'})}</span><span class="history-count">${done} / ${state.habits.length}</span><span class="history-progress"><i style="width:${state.habits.length?done/state.habits.length*100:0}%"></i></span>`;history.append(row);});
}
function render(){renderWeek();renderToday();renderManage();renderStats();}
function plural(n,one,few,many){const n10=n%10,n100=n%100;return n100>10&&n100<20?many:n10===1?one:n10>1&&n10<5?few:many;}
function toggleHabit(id) {
  if(selectedDate>today){showToast('Будущие дни пока нельзя отмечать');return;}
  const done=getDone(selectedDate); if(done.has(id))done.delete(id);else done.add(id); state.completed[selectedDate]=[...done];
  save();render();if(tg?.HapticFeedback)tg.HapticFeedback.impactOccurred('light');
  if(selectedDate===today&&done.size>=state.habits.length&&state.habits.length)showToast('День собран. Красиво! ✨');
}
function openDialog(id=null){editingId=id;const habit=state.habits.find(h=>h.id===id);$('#dialogTitle').textContent=habit?'Изменить привычку':'Новая привычка';$('#submitHabit').innerHTML=habit?'Сохранить изменения <span>→</span>':'Добавить в мой план <span>→</span>';$('#deleteHabit').classList.toggle('hidden',!habit);$('#habitName').value=habit?.name||'';$('#habitCategory').value=habit?.category||'Забота о себе';$('#habitEmoji').value=habit?.emoji||'✨';renderEmojis();$('#habitDialog').showModal();setTimeout(()=>$('#habitName').focus(),100);}
function renderEmojis(){const host=$('#emojiPicker');host.innerHTML='';EMOJIS.forEach(e=>{const b=document.createElement('button');b.type='button';b.className=`emoji-choice${$('#habitEmoji').value===e?' chosen':''}`;b.textContent=e;b.addEventListener('click',()=>{$('#habitEmoji').value=e;host.querySelectorAll('.emoji-choice').forEach(x=>x.classList.toggle('chosen',x===b));});host.append(b);});}
function showToast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2400);}
function showPage(name){document.querySelectorAll('.page').forEach(p=>p.classList.toggle('hidden',p.id!==`${name}Page`));document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('active',t.dataset.tab===name));window.scrollTo({top:0,behavior:'smooth'});}

$('#greeting').textContent=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long'}).format(new Date()).toUpperCase();
$('#profileButton .profile-letter').textContent=(tg?.initDataUnsafe?.user?.first_name?.[0]||'Я').toUpperCase();
$('#addHabit').addEventListener('click',()=>openDialog());$('#addHabitSecondary').addEventListener('click',()=>openDialog());$('#closeDialog').addEventListener('click',()=>$('#habitDialog').close());
document.querySelectorAll('.tab').forEach(tab=>tab.addEventListener('click',()=>showPage(tab.dataset.tab)));
document.addEventListener('click',event=>{
  const toggle=event.target.closest('[data-toggle]');if(toggle){toggleHabit(toggle.dataset.toggle);return;}
  const edit=event.target.closest('[data-edit]');if(edit){openDialog(edit.dataset.edit);return;}
  if(event.target.closest('[data-add]'))openDialog();
  const go=event.target.closest('[data-go]');if(go)showPage(go.dataset.go);
});
$('#habitForm').addEventListener('submit',event=>{event.preventDefault();const name=$('#habitName').value.trim();if(!name)return;const values={name,emoji:$('#habitEmoji').value,category:$('#habitCategory').value};if(editingId){state.habits=state.habits.map(h=>h.id===editingId?{...h,...values}:h);showToast('Привычка обновлена');}else{state.habits.push({id:crypto.randomUUID?.()||String(Date.now()),...values});showToast('Добавлено в твой план ✨');}save();$('#habitDialog').close();render();if(tg?.HapticFeedback)tg.HapticFeedback.notificationOccurred('success');});
$('#deleteHabit').addEventListener('click',()=>{if(!editingId)return;state.habits=state.habits.filter(h=>h.id!==editingId);Object.keys(state.completed).forEach(k=>state.completed[k]=state.completed[k].filter(id=>id!==editingId));save();$('#habitDialog').close();render();showToast('Привычка удалена');});
$('#habitDialog').addEventListener('click',event=>{if(event.target===$('#habitDialog'))$('#habitDialog').close();});
if(tg){tg.ready();tg.expand();tg.setHeaderColor?.('#11130f');tg.setBackgroundColor?.('#11130f');tg.enableClosingConfirmation?.();}
render();
