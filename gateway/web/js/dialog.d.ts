// Typen fuer den gemeinsamen Dialog-Helfer.
export interface DialogIds {
  dialog: string;
  title: string;
  body: string;
}
export function openDialog(ids: DialogIds, titleText: string, bodyHtml: string): void;
export function closeDialog(ids: DialogIds): void;
