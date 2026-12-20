const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const font = "Arial, Helvetica, sans-serif";
const mono = "Consolas, 'Courier New', monospace";

// Keep critical styling inline for clients that discard the head.
function detailsTable(rows) {
  const items = rows.filter(Boolean);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1b1b21"
    style="background-color:#1b1b21;border:1px solid #303038;border-radius:14px;table-layout:fixed">
    ${items.map(([label, value, code], index) => `
      <tr><td style="padding:13px 18px;${index ? 'border-top:1px solid #303038' : ''}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed">
          <tr>
            <td class="field" width="35%" valign="top" style="color:#bcbcc8;font:14px/21px ${font}">${escapeHtml(label)}</td>
            <td class="field" align="right" style="font:600 14px/21px ${code ? mono : font};color:#fafafa;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(value)}</td>
          </tr>
        </table>
      </td></tr>`).join('')}
  </table>`;
}

function renderEmail({ category, title, preview, greeting, description, rows, highlight, note, action }) {
  // Email clients cannot load a logo or support links from the sender's localhost.
  const frontend = (process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  const base = escapeHtml(!frontend || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(frontend)
    ? 'https://upperstore.pages.dev' : frontend);
  const text = 'font:16px/25px ' + font + ';color:#c8c8d2;overflow-wrap:anywhere';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${escapeHtml(title)}</title>
<style>
  table { border-spacing:0; mso-table-lspace:0; mso-table-rspace:0 }
  a[x-apple-data-detectors] { color:inherit!important; text-decoration:none!important }
  @media only screen and (max-width:560px) {
    .outer { padding:14px 8px!important }
    .inside { padding:24px 18px!important }
    .field { display:block!important; width:100%!important; text-align:left!important }
    .heading { font-size:27px!important; line-height:33px!important }
    .action { width:100%!important }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#09090b;font-family:${font}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#09090b">
<tr><td class="outer" align="center" style="padding:36px 16px">
<!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;table-layout:fixed;background-color:#121215;border:1px solid #292930;border-radius:20px" bgcolor="#121215">
  <tr><td class="inside" style="padding:24px 34px;border-bottom:1px solid #30272c;background-color:#1c1418;border-radius:20px 20px 0 0">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td width="58"><img width="46" height="40" src="${base}/email-logo.png" alt="" style="display:block;border:0;border-radius:10px"></td>
      <td style="font:bold 24px/30px ${font};letter-spacing:-1px;color:#ffffff"><span style="color:#ff454c">Upper</span> Store</td>
    </tr></table>
  </td></tr>
  <tr><td class="inside" align="left" style="padding:32px 34px">
    <div style="color:#ff757a;font:bold 12px/18px ${font};letter-spacing:1.6px;text-transform:uppercase">${escapeHtml(category)}</div>
    <h1 class="heading" style="font:bold 32px/39px ${font};color:#fafafa;letter-spacing:-1px;margin:8px 0 20px;overflow-wrap:anywhere">${escapeHtml(title)}<span style="color:#ff454c">.</span></h1>
    <p style="${text};margin:0 0 6px;color:#f5f5f7">${escapeHtml(greeting)}</p>
    <p style="${text};margin:0 0 22px">${escapeHtml(description)}</p>
    ${highlight ? `<div style="padding:16px 18px;background-color:#29191e;border-left:3px solid #ff454c;border-radius:8px;margin-bottom:18px">
      <div style="font:bold 13px/20px ${font};color:#ff989c;margin-bottom:5px">${escapeHtml(highlight.label)}</div>
      <div style="font:${highlight.code ? 'bold 18px/26px ' + mono : '16px/24px ' + font};color:#fff;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(highlight.value)}</div>
    </div>` : ''}
    ${detailsTable(rows)}
    <div style="margin-top:24px;font:bold 16px/24px ${font};color:#fff">${escapeHtml(note.heading)}</div>
    ${note.lines.map(line => `<p style="${text};font-size:15px;margin:6px 0 0">${escapeHtml(line)}</p>`).join('')}
    ${action ? `<table class="action" role="presentation" cellpadding="0" cellspacing="0" style="margin-top:26px"><tr>
      <td align="center" bgcolor="#cf2028" style="border-radius:10px;mso-padding-alt:14px 22px">
        <a href="${base}${action.path}" style="display:block;padding:14px 22px;color:#fff;font:bold 15px/20px ${font};text-decoration:none">${escapeHtml(action.label)} &rarr;</a>
      </td></tr></table>` : ''}
  </td></tr>
  <tr><td align="center" style="padding:20px 14px;border-top:1px solid #292930;font:13px/21px ${font};color:#aaaab6">
    &copy; ${new Date().getFullYear()} Upper Store &nbsp; &middot; &nbsp;
    <a style="color:#d6d6de" href="${base}/faq">FAQ</a> &nbsp; &middot; &nbsp;
    <a style="color:#d6d6de" href="${base}/contact">Contact support</a>
  </td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
}

module.exports = { renderEmail, escapeHtml };
