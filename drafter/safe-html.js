/* The one place where text is made fit for markup: global SAFE_HTML. A classic script with no page and no dependency, loaded before
   the app, which takes these and has no copies of its own. Text is escaped once, where it is put into the markup.

   escapeHtml(v)      text between tags, or inside a double-quoted attribute
   escapeAttr(v)      the same for any quoted attribute, and for XML's
   cssColor(v, d)     a color as it may stand in a style or a color attribute; anything else is d
   imageURL(v)        a picture's own address (a data: or blob: URL); anything else is "": no picture is fetched from elsewhere */
(function (root) {
  'use strict';
  const TEXT = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\x22": "&quot;" };
  const ATTR = { ...TEXT, "\x27": "&#39;", "\x60": "&#96;", "\n": "&#10;", "\r": "&#13;", "\t": "&#9;" };
  const COLOR = [/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i, /^(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/]+\)$/i, /^[a-z]{3,24}$/i, /^var\(--[a-z0-9-]+\)$/i];
  const PICTURE = /^data:image\/[a-z0-9.+-]+(?:;[a-z0-9.=+-]+)*,/i, BLOB = /^blob:[a-z0-9:/.%_-]+$/i;

  function escapeHtml(v) { return String(v).replace(/[&<>\x22]/g, (c) => TEXT[c]); }
  function escapeAttr(v) { return String(v).replace(/[&<>\x22\x27\x60\n\r\t]/g, (c) => ATTR[c]); }
  function cssColor(v, d) { return typeof v === "string" && COLOR.some((re) => re.test(v)) ? v : d === undefined ? "transparent" : d; }
  function imageURL(v) { return typeof v === "string" && (PICTURE.test(v) || BLOB.test(v)) ? v : ""; }
  // a picture as a style's url('…'): nothing in it can end the url or the attribute
  function cssImage(v) {
    const u = imageURL(v).replace(/[\x22\x27()\\<>&;\s\x60]/g, (c) => (c === ";" ? c : "%" + c.charCodeAt(0).toString(16).padStart(2, "0")));
    return u ? "url(&#39;" + u + "&#39;)" : "none";
  }

  const api = Object.freeze({ escapeHtml, escapeAttr, cssColor, imageURL, cssImage });
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SAFE_HTML = api;
})(typeof globalThis === "object" ? globalThis : this);
