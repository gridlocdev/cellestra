import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chartImageStyle, LIGHT_CHART_COLORS, standaloneChartSvg } from '../src/objects/chartImage.ts';

const drawn =
  '<svg xmlns="http://www.w3.org/2000/svg" class="cs-chart cs-chart-light" width="600" height="360" viewBox="0 0 600 360" role="img" aria-label="Sales"><rect class="cs-chart-fill-bg" x="0" y="0" width="600" height="360"/><line stroke-width="1" class="cs-chart-stroke-axis"/></svg>';

describe('standaloneChartSvg', () => {
  it('shows the chart at the size asked for, keeping the viewBox it was drawn at', () => {
    const svg = standaloneChartSvg(drawn, 288, 172.6);
    const open = /^<svg[^>]*>/.exec(svg)![0];
    expect(open).toContain('width="288" height="173"');
    expect(open).toContain('viewBox="0 0 600 360"');
    expect(open.match(/\swidth=/g)).toHaveLength(1);
    expect(open.match(/xmlns=/g)).toHaveLength(1);
  });

  it('carries its own style sheet right after the opening tag and keeps the shapes as drawn', () => {
    const svg = standaloneChartSvg(drawn, 600, 360);
    expect(svg).toMatch(/^<svg[^>]*><style>\.cs-chart\{font-family:/);
    expect(svg).toContain('<rect class="cs-chart-fill-bg" x="0" y="0" width="600" height="360"/>');
    expect(svg).toContain('<line stroke-width="1" class="cs-chart-stroke-axis"/>');
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  it('adds the SVG namespace when the markup has none', () => {
    const svg = standaloneChartSvg('<svg viewBox="0 0 10 10"><rect/></svg>', 10, 10);
    expect(/^<svg[^>]*>/.exec(svg)![0]).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  it('refuses markup that is not an SVG element', () => {
    expect(() => standaloneChartSvg('<div></div>', 10, 10)).toThrow();
  });
});

describe('chartImageStyle', () => {
  it('gives every theme role a fill and a stroke', () => {
    const style = chartImageStyle();
    for (const [role, color] of Object.entries(LIGHT_CHART_COLORS)) {
      expect(style).toContain(`.cs-chart-fill-${role}{fill:${color}}`);
      expect(style).toContain(`.cs-chart-stroke-${role}{stroke:${color}}`);
    }
  });

  it('uses the light theme’s colours from charts.css', () => {
    const css = readFileSync(new URL('../src/charts/charts.css', import.meta.url), 'utf8');
    const light = /\.cs-chart\.cs-chart-light\s*\{([^}]*)\}/.exec(css)![1]!;
    for (const [role, color] of Object.entries(LIGHT_CHART_COLORS)) {
      expect(light).toContain(`--cs-chart-${role}: ${color};`);
    }
  });
});
