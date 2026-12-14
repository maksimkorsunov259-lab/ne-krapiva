import {esc} from './ui.js';

// A single named input is the source of truth for forms, older records and drafts.
// The options are an optional shortcut. Selecting one dispatches the same events as typing.
export function suggestionField(label, name, value, groups, attrs='') {
  const id='suggest-'+name;
  const options = items => items.map(item=>{
    const {value,label}=typeof item==='string'?{value:item,label:item}:item;
    return `<div role="option" data-value="${esc(value)}" aria-selected="false">${esc(label)}</div>`;
  }).join('');
  const list = !groups[0]?.items ? options(groups) : groups.map(group=>
    `<div role="group" aria-label="${esc(group.title)}" class="${group.separate?'other-medicines':''}">
      <div class="suggest-title" aria-hidden="true">${esc(group.title)}</div>
      ${options(group.items)}
    </div>`
  ).join('');
  return `<div class="field suggestions">
    <label for="${id}">${esc(label)}</label>
    <div class="suggest-input">
      <input id="${id}" type="text" name="${name}" value="${esc(value)}" role="combobox"
        autocomplete="off" aria-autocomplete="list" aria-controls="${id}-list"
        aria-expanded="false" ${attrs}>
      <button type="button" class="suggest-toggle" aria-label="Показать варианты для поля «${esc(label)}»"
        aria-controls="${id}-list" aria-expanded="false" tabindex="-1">
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="m4 7 6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </div>
    <div id="${id}-list" class="suggest-list" role="listbox" aria-label="${esc(label)}" hidden>${list}</div>
  </div>`;
}

const normalize = text => text.toLowerCase().trim().replaceAll('ё','е').replaceAll('.',',');

export function bindSuggestions(form) {
  let closeCurrent;
  for (const field of form.querySelectorAll('.suggestions')) {
    const input=field.querySelector('input');
    const toggle=field.querySelector('button');
    const list=field.querySelector('[role=listbox]');
    const options=[...list.querySelectorAll('[role=option]')];
    const groups=[...list.querySelectorAll('[role=group]')];
    const hint=field.querySelector('label').textContent;
    options.forEach((option,i)=>{option.id=list.id+'-'+i;});
    let visible=[],active=null;
    function highlight(option) {
      if(active) active.setAttribute('aria-selected','false');
      active=option;
      if(!active) {input.removeAttribute('aria-activedescendant');return;}
      active.setAttribute('aria-selected','true');
      input.setAttribute('aria-activedescendant',active.id);
      active.scrollIntoView({block:'nearest'});
    }
    function expand(open) {
      list.hidden=!open;
      for (const el of [input,toggle]) el.setAttribute('aria-expanded',String(open));
      toggle.setAttribute('aria-label',(open?'Скрыть':'Показать')+' варианты для поля «'+hint+'»');
    }
    function close() {
      highlight(null);
      expand(false);
      if(closeCurrent===close)closeCurrent=null;
    }
    function open(query='') {
      if(input.disabled)return;
      if(closeCurrent && closeCurrent!==close)closeCurrent();
      highlight(null);
      const search=normalize(query);
      visible=options.filter(option=>{
        const text=normalize(option.textContent);
        const match=input.inputMode==='decimal'?text.startsWith(search):text.includes(search)||normalize(option.dataset.value).includes(search);
        option.hidden=!match;
        return match;
      });
      for(const group of groups)group.hidden=!group.querySelector('[role=option]:not([hidden])');
      if(!visible.length){close();return;}
      closeCurrent=close;
      const firstOpen=list.hidden;
      expand(true);
      list.scrollTop=0;
      if(firstOpen)list.scrollIntoView({block:'nearest'});
    }
    function choose(option) {
      if(!option||input.disabled)return;
      input.value=option.dataset.value;
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
      close();
    }
    input.addEventListener('input',()=>open(input.value));
    input.addEventListener('click',()=>open());
    toggle.addEventListener('click',()=>list.hidden?open():close());
    // Prevent a mouse click on a suggestion from blurring the input before selection.
    list.addEventListener('mousedown',event=>event.preventDefault());
    list.addEventListener('click',event=>choose(event.target.closest('[role=option]')));
    field.addEventListener('focusout',event=>{
      if(!field.contains(event.relatedTarget))close();
    });
    field.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&!list.hidden){
        event.preventDefault();event.stopPropagation();close();return;
      }
      if(event.key==='Enter'&&!list.hidden){
        event.preventDefault();
        if(active)choose(active);else close();
        return;
      }
      if(!['ArrowDown','ArrowUp'].includes(event.key))return;
      event.preventDefault();
      if(list.hidden)open();
      const step=event.key==='ArrowDown'?1:-1;
      const pos=active?visible.indexOf(active):step===1?-1:visible.length;
      highlight(visible[(pos+step+visible.length)%visible.length]);
    });
  }
  form.addEventListener('pointerdown',e=>{
    if(!e.target.closest('.suggestions'))closeCurrent?.();
  });
}
