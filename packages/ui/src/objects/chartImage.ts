// A floating chart as a picture for other apps (PRD §8.21): Copy puts a PNG of it on the clipboard.
// The picture is the same ChartSvg the object layer draws, at the chart's size, in the light theme.
import type { ResolvedChart } from '@cellestra/core';
import { h, render } from 'preact';
import { ChartSvg } from '../charts/ChartSvg.tsx';
import { chartScale } from './ObjectLayer.tsx';

/** The light chart theme's colours, as `.cs-chart.cs-chart-light` sets them in charts.css. */
export const LIGHT_CHART_COLORS = {
  bg: '#ffffff',
  text: '#222222',
  muted: '#6a6a6a',
  axis: '#bbbbbb',
  grid: 'rgba(136, 136, 136, 0.25)',
} as const;

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif";

/**
 * The style sheet a standalone chart carries: an SVG drawn as an image sees none of the page's CSS,
 * so the theme roles' classes get their light colours here.
 */
export function chartImageStyle(): string {
  const rules = Object.entries(LIGHT_CHART_COLORS).map(
    ([role, color]) => `.cs-chart-fill-${role}{fill:${color}}.cs-chart-stroke-${role}{stroke:${color}}`,
  );
  return `.cs-chart{font-family:${FONT}}${rules.join('')}`;
}

/**
 * `markup`, one serialised `<svg>` element as ChartSvg draws it, made to stand alone: shown at
 * `width` × `height` (its viewBox keeps the size it was drawn at, so it scales as the object layer
 * scales it), with its own style sheet and the SVG namespace.
 */
export function standaloneChartSvg(markup: string, width: number, height: number): string {
  const open = /^<svg\b[^>]*>/.exec(markup);
  if (!open) throw new Error('Not an SVG element');
  let tag = open[0].replace(/\s(width|height)="[^"]*"/g, '');
  if (!/\sxmlns="/.test(tag)) tag = tag.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  tag = tag.replace(/^<svg/, `<svg width="${round(width)}" height="${round(height)}"`);
  return `${tag}<style>${chartImageStyle()}</style>${markup.slice(open[0].length)}`;
}

const round = (n: number) => Math.max(1, Math.round(n));

/** The chart's SVG, drawn by ChartSvg as the object layer draws it at `width` × `height`. */
export function chartSvgMarkup(chart: ResolvedChart | null, width: number, height: number): string {
  const scale = chartScale(width);
  const host = document.createElement('div');
  render(h(ChartSvg, { chart, width: width / scale, height: height / scale, dark: false }), host);
  const svg = host.querySelector('svg');
  const markup = svg ? new XMLSerializer().serializeToString(svg) : '';
  render(null, host);
  if (!markup) throw new Error('The chart drew no SVG');
  return standaloneChartSvg(markup, width, height);
}

/**
 * A PNG of the chart at `width` × `height` sheet px, `pixelRatio` image pixels to each (1 to 4), on white.
 * Rejects where the browser can't draw the SVG onto a canvas.
 */
export async function chartPng(
  chart: ResolvedChart | null,
  width: number,
  height: number,
  pixelRatio = 1,
): Promise<Blob> {
  const svg = chartSvgMarkup(chart, width, height);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const ratio = Math.min(4, Math.max(1, pixelRatio));
  const canvas = document.createElement('canvas');
  canvas.width = round(width * ratio);
  canvas.height = round(height * ratio);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas to draw the chart on');
  context.fillStyle = LIGHT_CHART_COLORS.bg;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The chart did not encode as PNG'))),
      'image/png',
    ),
  );
}
