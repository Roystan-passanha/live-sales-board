// Where the sales come from: a Google Sheet shared as "anyone with the link can view", or the built-in demo.
// The sheet is read straight from Google by the visitor's browser. Nothing passes through any other server.

/** Read one tab of a sheet. Returns { headers, rows }. Throws an Error with a message a person can act on. */
export async function readSheet({ id, gid }) {
  if (!/^[A-Za-z0-9_-]{20,}$/.test(id) || !/^\d+$/.test(String(gid))) throw new Error('That does not look like a Google Sheets link.');
  let text;
  try {
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:json&headers=1&gid=${gid}&_=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    text = await res.text();
  } catch (e) {
    throw new Error('The sheet could not be read. In Google Sheets press Share, set "General access" to "Anyone with the link" as Viewer, then try again. If that is already set, check the internet connection.');
  }
  const start = text.indexOf('{'), end = text.lastIndexOf('}');
  let data;
  try { data = JSON.parse(text.slice(start, end + 1)); } catch (e) { throw new Error('Google sent back something that is not a sheet. Check that the link opens a spreadsheet and that it is shared with "Anyone with the link".'); }
  if (data.status !== 'ok' || !data.table) throw new Error((data.errors && data.errors[0] && data.errors[0].detailed_message) || 'Google could not read that tab of the sheet.');
  const cols = data.table.cols, keep = cols.map((c, i) => i).filter(i => (cols[i].label || '').trim() !== '' || data.table.rows.some(r => r.c[i] && r.c[i].v !== null));
  const headers = keep.map(i => (cols[i].label || '').trim() || `Column ${cols[i].id || i + 1}`);
  const rows = data.table.rows.map(r => keep.map(i => { const c = r.c[i]; return c && c.v !== undefined ? c.v : null; }));
  return { headers, rows };
}
