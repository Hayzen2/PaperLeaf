#!/usr/bin/env node
/**
 * Recolours an SVG exported by Archify (`export-svg.mjs ... light`) with the
 * Paperleaf "Aubergine & Rosewood" light palette. Archify drives every colour
 * through CSS custom properties, so this only appends one override block; the
 * geometry and text are untouched.
 *
 * Usage: node scripts/diagram-palette.mjs <input.svg> <output.svg>
 */
import { readFileSync, writeFileSync } from 'node:fs'

const [input, output] = process.argv.slice(2)
if (!input || !output) {
  console.error('Usage: node scripts/diagram-palette.mjs <input.svg> <output.svg>')
  process.exit(1)
}

// Palette: bg #F6F1EF, surface #FFFDF8, sidebar #ECE2E5, text #352C33,
// muted #74656E, primary #78405C, secondary #B76E72, border #DED2D8,
// selected #E6D4DF, hover #F0E5EA. Semantic node colours are tints and
// shades of those values so categories stay distinguishable.
const tokens = {
  '--bg': '#F6F1EF',
  '--grid': '#ECE2E5',
  '--canvas-dot': '#E4D8DD',
  '--text': '#352C33',
  '--text-muted': '#74656E',
  '--text-dim': '#9C8D96',
  '--text-faint': '#74656E',
  '--panel': '#FFFDF8',
  '--panel-border': '#DED2D8',
  '--lane-fill': 'rgba(255, 253, 248, 0.55)',
  '--lane-stroke': '#DED2D8',
  '--arrow': '#74656E',
  '--arrow-emphasis': '#78405C',
  '--arrow-security': '#9E4F57',
  '--arrow-dashed': '#B76E72',
  '--edge-label': '#5E4E58',
  '--mask': '#FFFDF8',
  '--reader-accent': '#78405C',
  // Presentation (main thread): aubergine.
  '--frontend-fill': '#E6D4DF',
  '--frontend-stroke': '#78405C',
  // Application logic (main thread): ink on paper.
  '--backend-fill': '#FFFDF8',
  '--backend-stroke': '#5A4752',
  // Persistence: muted plum-grey on the sidebar tone.
  '--database-fill': '#ECE2E5',
  '--database-stroke': '#74656E',
  // Static hosting: warm neutral.
  '--cloud-fill': '#F4EBE3',
  '--cloud-stroke': '#8C7466',
  // Offline infrastructure / gates: deep rosewood.
  '--security-fill': '#FFFDF8',
  '--security-stroke': '#9E4F57',
  // Web Workers: rosewood.
  '--messagebus-fill': '#F5E1DF',
  '--messagebus-stroke': '#B76E72',
  // People and terminals.
  '--external-fill': '#F0E5EA',
  '--external-stroke': '#74656E',
}

const block = `<style data-paperleaf-palette="aubergine-rosewood">
svg[data-theme][data-preset], svg[data-theme] { ${Object.entries(tokens)
  .map(([name, value]) => `${name}: ${value} !important;`)
  .join(' ')} }
</style>`

// The export paints its backdrop with a literal light-theme colour.
const svg = readFileSync(input, 'utf8').replaceAll('fill="#f4f5f7"', 'fill="#F6F1EF"')
if (!/data-theme="light"/.test(svg)) {
  console.error('Expected a light-theme Archify SVG export.')
  process.exit(1)
}
const marker = svg.lastIndexOf('</style>')
if (marker < 0) {
  console.error('No <style> block found in the SVG.')
  process.exit(1)
}
const at = marker + '</style>'.length
writeFileSync(output, svg.slice(0, at) + block + svg.slice(at))
console.log(`Wrote ${output}`)
