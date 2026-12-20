import { escapeHtml } from './html'
import { createZip } from './zip'

export interface EpubChapter {
  title: string
  html: string
}

/** Front matter for a manuscript: a title page and the contents in the reading order. */
export interface EpubFront {
  author?: string
  subtitle?: string
  cover?: boolean
  contents?: boolean
}

const css = `body{font-family:Georgia,serif;line-height:1.6;margin:0 5%}h1,h2,h3{line-height:1.25}
pre{white-space:pre-wrap;font-family:monospace;font-size:.85em;background:#f5f0f2;padding:.6em}
blockquote{margin-left:0;padding-left:1em;border-left:2px solid #b76e72;font-style:italic}
img{max-width:100%}figure.ink-block{margin:1em 0}figure.ink-block svg{display:block;max-width:100%;height:auto}table{border-collapse:collapse}td,th{border:1px solid #999;padding:.2em .4em}
section.cover{text-align:center;margin-top:30%}section.cover h1{font-size:2em}`

function xhtml(title: string, body: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head><title>${escapeHtml(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>${body}</body></html>`
}

/** Builds an EPUB 3 package entirely in the browser. */
export function buildEpub(
  title: string,
  chapters: EpubChapter[],
  id: string,
  front: EpubFront = {},
): Uint8Array {
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const items = chapters.map((chapter, i) => ({
    ...chapter,
    file: `chapter-${i + 1}.xhtml`,
    id: `c${i + 1}`,
  }))
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">urn:paperleaf:${escapeHtml(id)}</dc:identifier>
<dc:title>${escapeHtml(title)}</dc:title><dc:language>en</dc:language>${
    front.author ? `<dc:creator>${escapeHtml(front.author)}</dc:creator>` : ''
  }
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="css" href="style.css" media-type="text/css"/>${
    front.cover ? '\n<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>' : ''
  }
${items.map((item) => `<item id="${item.id}" href="${item.file}" media-type="application/xhtml+xml"${item.html.includes('<svg') ? ' properties="svg"' : ''}/>`).join('\n')}
</manifest>
<spine>${front.cover ? '<itemref idref="cover"/>' : ''}${
    front.contents ? '<itemref idref="nav"/>' : ''
  }${items.map((item) => `<itemref idref="${item.id}"/>`).join('')}</spine>
</package>`
  const nav = xhtml(
    title,
    `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${items
      .map((item) => `<li><a href="${item.file}">${escapeHtml(item.title)}</a></li>`)
      .join('')}</ol></nav>`,
  )
  return createZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    {
      name: 'META-INF/container.xml',
      data: `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    },
    { name: 'OEBPS/content.opf', data: opf },
    { name: 'OEBPS/nav.xhtml', data: nav },
    { name: 'OEBPS/style.css', data: css },
    ...(front.cover
      ? [
          {
            name: 'OEBPS/cover.xhtml',
            data: xhtml(
              title,
              `<section epub:type="titlepage" class="cover"><h1>${escapeHtml(title)}</h1>${
                front.subtitle ? `<p>${escapeHtml(front.subtitle)}</p>` : ''
              }${front.author ? `<p>${escapeHtml(front.author)}</p>` : ''}</section>`,
            ),
          },
        ]
      : []),
    ...items.map((item) => ({
      name: `OEBPS/${item.file}`,
      data: xhtml(item.title, `<h1>${escapeHtml(item.title)}</h1>${item.html}`),
    })),
  ])
}
