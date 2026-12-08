/** Save a generated file (the working papers) as a normal download. Returns a short message for the status bar. */
export async function saveFile(filename: string, data: Uint8Array | string, mime: string): Promise<string> {
  const blob = new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return `Downloaded ${filename}.`;
}
