// Gemeinsamer Helfer fuer die nativen Dialoge (Pakete und Faehigkeiten).
import { $ } from './lib.js';

// Oeffnet ein <dialog> mit Titel und Inhalt (Markup muss bereits maskiert sein).
export function openDialog(ids, titleText, bodyHtml) {
  const dialog = $(ids.dialog);
  const title = $(ids.title);
  const body = $(ids.body);
  if (!dialog || !title || !body) return;
  title.textContent = titleText;
  body.innerHTML = bodyHtml;
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

export function closeDialog(ids) {
  const dialog = $(ids.dialog);
  const body = $(ids.body);
  if (!dialog) return;
  if (typeof dialog.close === 'function' && dialog.open) dialog.close();
  else dialog.removeAttribute('open');
  if (body) body.innerHTML = '';
}
