// Shared by the family of offline diaries. Keep a local copy in each app.
window.FamilyCalendar = (() => {
  const weekday = new Intl.DateTimeFormat('ru-RU', {weekday: 'short', timeZone: 'UTC'});
  const fullDate = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});
  const shortDate = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'long', timeZone: 'UTC'});
  // Use a fixed year suffix across browsers, even when the locale omits it.
  function birthDate(date) {
    if (!date) return '';
    const value = new Date(date + 'T12:00:00Z');
    return shortDate.format(value) + ' ' + value.getUTCFullYear() + '\u00a0г.';
  }

  function detailDate(date) {
    const value = new Date(date + 'T12:00:00Z');
    return (value.getUTCFullYear() === new Date().getFullYear() ? shortDate : fullDate).format(value);
  }
  const marks = {ok: '✓', symptom: '!', pending: '◌', skip: '—', empty: '·', recorded: '✓'};
  const escape = text => String(text).replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));

  function dayButton(date, selectedDate, status, description) {
    const value = new Date(date + 'T12:00:00Z');
    return `<button type="button" class="family-calendar-day" data-day="${escape(date)}" data-status="${escape(status)}" aria-pressed="${date === selectedDate}" aria-label="${escape(fullDate.format(value) + ': ' + description)}"><small>${weekday.format(value)}</small>${value.getUTCDate()}<b>${marks[status]}</b></button>`;
  }

  function recordWeek(dates, recordedDates, selectedDate, title) {
    const description = date => recordedDates.has(date) ? 'есть запись' : 'нет записи';
    const days = dates.map(date => dayButton(date, selectedDate, recordedDates.has(date) ? 'recorded' : 'empty', description(date)));
    return `<div class="family-calendar-head"><h3>${escape(title)}</h3><button type="button" data-week-records>Все записи</button></div>
      <div class="family-calendar-week">${days.join('')}</div>
      <p class="family-calendar-key"><span>✓ есть запись</span><span>· нет записи</span></p>
      <p class="family-calendar-detail" aria-live="polite">${detailDate(selectedDate)}: ${description(selectedDate)}</p>`;
  }

  return Object.freeze({dayButton, recordWeek, detailDate, birthDate});
})();
