// Regressionstest fuer das globale Hilfe-Popup in web/js/app.js: Native
// <dialog>-Elemente liegen im Top-Layer, ein Popup am Body bliebe dahinter.
// Das Popup muss deshalb in den aufrufenden Dialog (sonst an den Body)
// gehaengt werden. Die Popup-Sektion wird isoliert mit DOM-Stub ausgefuehrt,
// weil app.js beim Import die gesamte Admin-UI initialisiert.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

type Listener = (event: Record<string, unknown>) => void;

class FakeElement {
  readonly tagName: string;
  parentElement: FakeElement | null = null;
  readonly children: FakeElement[] = [];
  readonly attrs: Record<string, string> = {};
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  textContent = '';
  offsetWidth = 120;
  offsetHeight = 40;
  private classes = new Set<string>();
  readonly classList = {
    add: (name: string) => {
      this.classes.add(name);
    },
    remove: (name: string) => {
      this.classes.delete(name);
    },
    contains: (name: string) => this.classes.has(name),
    toggle: (name: string) => {
      if (this.classes.has(name)) this.classes.delete(name);
      else this.classes.add(name);
    },
  };

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  get className(): string {
    return [...this.classes].join(' ');
  }

  set className(value: string) {
    this.classes = new Set(value.split(/\s+/).filter(Boolean));
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) {
      const oldParent = node.parentElement;
      if (oldParent) {
        const index = oldParent.children.indexOf(node);
        if (index >= 0) oldParent.children.splice(index, 1);
      }
      node.parentElement = this;
      this.children.push(node);
    }
  }

  contains(node: unknown): boolean {
    if (node === this) return true;
    return this.children.some((child) => child.contains(node));
  }

  matches(selector: string): boolean {
    if (selector === 'dialog') return this.tagName === 'DIALOG';
    if (selector === 'button.help') return this.tagName === 'BUTTON' && this.classList.contains('help');
    if (selector === '.field') return this.classList.contains('field');
    if (selector === '.field-help') return this.classList.contains('field-help');
    return false;
  }

  closest(selector: string): FakeElement | null {
    if (this.matches(selector)) return this;
    return this.parentElement ? this.parentElement.closest(selector) : null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }

  getBoundingClientRect(): { left: number; top: number; bottom: number; right: number } {
    return { left: 100, top: 200, bottom: 220, right: 120 };
  }
}

interface Harness {
  body: FakeElement;
  helpPop: FakeElement;
  created: FakeElement[];
  dispatchClick: (target: FakeElement) => void;
  dispatchDoc: (type: string, event?: Record<string, unknown>) => void;
  dispatchWindow: (type: string) => void;
}

function setup(): Harness {
  const source = readFileSync(join(process.cwd(), 'web', 'js', 'app.js'), 'utf8');
  const start = source.indexOf('const helpPop = document.createElement');
  const end = source.indexOf('// Native Browser-Tooltips');
  assert.ok(start >= 0 && end > start, 'Hilfe-Popup-Abschnitt in app.js gefunden');

  const body = new FakeElement('body');
  const created: FakeElement[] = [];
  const docListeners = new Map<string, Listener[]>();
  const winListeners = new Map<string, Listener[]>();
  const documentStub = {
    body,
    createElement: (tag: string) => {
      const element = new FakeElement(tag);
      created.push(element);
      return element;
    },
    addEventListener: (type: string, fn: Listener) => {
      docListeners.set(type, [...(docListeners.get(type) ?? []), fn]);
    },
    querySelectorAll: () => [] as FakeElement[],
  };
  const windowStub = {
    innerWidth: 1000,
    innerHeight: 800,
    addEventListener: (type: string, fn: Listener) => {
      winListeners.set(type, [...(winListeners.get(type) ?? []), fn]);
    },
  };

  vm.runInNewContext(source.slice(start, end), {
    document: documentStub,
    window: windowStub,
    Element: FakeElement,
  });

  const helpPop = created.find((element) => element.classList.contains('help-pop'));
  assert.ok(helpPop, 'Hilfe-Popup wird erzeugt');
  const fire = (listeners: Map<string, Listener[]>, type: string, event: Record<string, unknown> = {}) => {
    for (const fn of listeners.get(type) ?? []) fn(event);
  };

  return {
    body,
    helpPop,
    created,
    dispatchClick: (target) => fire(docListeners, 'click', { target, stopPropagation: () => {} }),
    dispatchDoc: (type, event) => fire(docListeners, type, event),
    dispatchWindow: (type) => fire(winListeners, type),
  };
}

function helpButton(text: string): FakeElement {
  const button = new FakeElement('button');
  button.className = 'help';
  button.setAttribute('data-help', text);
  return button;
}

test('Hilfe-Popup haengt im aufrufenden Dialog und wechselt mit dem Dialog', () => {
  const h = setup();
  const dialogA = new FakeElement('dialog');
  const buttonA = helpButton('Hilfe A');
  dialogA.append(buttonA);
  h.body.append(dialogA);
  const dialogB = new FakeElement('dialog');
  const buttonB = helpButton('Hilfe B');
  dialogB.append(buttonB);
  h.body.append(dialogB);

  h.dispatchClick(buttonA);
  assert.equal(h.helpPop.parentElement, dialogA, 'Popup ist Kind des aufrufenden Dialogs');
  assert.equal(h.body.children.includes(h.helpPop), false, 'Popup bleibt nicht am Body');
  assert.equal(h.helpPop.classList.contains('hidden'), false, 'Popup sichtbar');
  assert.equal(h.helpPop.textContent, 'Hilfe A');
  assert.equal(h.helpPop.style.left, '100px');
  assert.equal(h.helpPop.style.top, '226px');

  h.dispatchClick(buttonB);
  assert.equal(h.helpPop.parentElement, dialogB, 'Popup wechselt in den zweiten Dialog');
  assert.equal(dialogA.contains(h.helpPop), false, 'kein Rest im ersten Dialog');
  assert.equal(h.created.filter((element) => element.classList.contains('help-pop')).length, 1, 'kein doppeltes Popup');
});

test('Hilfe-Popup ausserhalb von Dialogen haengt am Body', () => {
  const h = setup();
  const field = new FakeElement('div');
  field.className = 'field';
  const button = helpButton('Hilfe Seite');
  field.append(button);
  h.body.append(field);

  h.dispatchClick(button);
  assert.equal(h.helpPop.parentElement, h.body, 'Fallback bleibt am Body');
  assert.equal(h.helpPop.classList.contains('hidden'), false, 'Popup sichtbar');
  assert.equal(h.helpPop.textContent, 'Hilfe Seite');
});

test('Hilfe-Popup wird per Aussenklick, Escape, Scroll, Resize und Dialog-Schliessen versteckt', () => {
  const h = setup();
  const dialog = new FakeElement('dialog');
  const button = helpButton('Hilfe Dialog');
  dialog.append(button);
  h.body.append(dialog);
  const open = () => {
    h.dispatchClick(button);
    assert.equal(h.helpPop.classList.contains('hidden'), false, 'Popup vor dem Ausblenden sichtbar');
  };

  open();
  h.dispatchClick(h.body);
  assert.equal(h.helpPop.classList.contains('hidden'), true, 'Aussenklick versteckt');

  open();
  h.dispatchDoc('keydown', { key: 'Escape' });
  assert.equal(h.helpPop.classList.contains('hidden'), true, 'Escape versteckt');

  open();
  h.dispatchWindow('scroll');
  assert.equal(h.helpPop.classList.contains('hidden'), true, 'Scrollen versteckt');

  open();
  h.dispatchWindow('resize');
  assert.equal(h.helpPop.classList.contains('hidden'), true, 'Resize versteckt');

  open();
  h.dispatchDoc('close', { target: dialog });
  assert.equal(h.helpPop.classList.contains('hidden'), true, 'Dialog-Schliessen versteckt');
  assert.equal(h.helpPop.parentElement, dialog, 'Popup bleibt im Dialog, kein Body-Rest');
});
