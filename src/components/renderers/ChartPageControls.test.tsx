// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useRef, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChartPageControls } from './ChartPageControls';

function Chart({initial = 1}: {initial?: number}) {
  const plot = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(initial);
  const years = ['2023', '2024', '2025'];
  return <>
    <ChartPageControls label="Year" members={years} index={index} onChange={setIndex} plotRef={plot} />
    {/* The plot is a keyboard target with native listeners registered through the ref. */}
    {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
    {index >= 0 && <div tabIndex={0} ref={plot}><span>{years[index]}</span><button>Zoom</button></div>}
  </>;
}

afterEach(() => { cleanup(); vi.useRealTimers(); });

it('keeps the member picker, arrows and slider together and stops at either end', () => {
  render(<Chart />);
  const previous = screen.getByRole('button', {name: 'Previous page'});
  const next = screen.getByRole('button', {name: 'Next page'});
  const slider = screen.getByRole('slider');
  const picker = screen.getByLabelText('Page member');
  fireEvent.click(previous);
  expect(previous).toBeDisabled();
  expect(picker).toHaveDisplayValue('2023');
  fireEvent.change(slider, {target: {value: '2'}});
  expect(next).toBeDisabled();
  expect(picker).toHaveDisplayValue('2025');
  fireEvent.change(picker, {target: {value: '0'}});
  expect(slider).toHaveAttribute('aria-valuetext', '2023');
  fireEvent.click(next);
  expect(slider).toHaveAttribute('aria-valuetext', '2024');
});

it('only takes wheel and keyboard navigation after focusing the plot', () => {
  render(<Chart />);
  const cell = screen.getByText('2024', {selector: 'span'});
  const plot = cell.parentElement!;
  expect(fireEvent.wheel(cell, {deltaY: 120})).toBe(true);
  fireEvent.click(cell);
  expect(plot).toHaveFocus();
  expect(fireEvent.wheel(cell, {deltaY: 120, ctrlKey: true})).toBe(true);
  expect(fireEvent.wheel(cell, {deltaX: 250, deltaY: 120})).toBe(true);
  expect(cell).toHaveTextContent('2024');
  expect(fireEvent.wheel(cell, {deltaY: 120})).toBe(false);
  expect(cell).toHaveTextContent('2025');
  fireEvent.keyDown(plot, {key: 'ArrowLeft'});
  expect(cell).toHaveTextContent('2024');
  const zoom = screen.getByText('Zoom');
  zoom.focus();
  fireEvent.click(zoom);
  expect(zoom).toHaveFocus();
  fireEvent.keyDown(zoom, {key: 'ArrowRight'});
  expect(cell).toHaveTextContent('2024');
});

it('accumulates small trackpad deltas and suppresses momentum between pages', () => {
  vi.useFakeTimers();
  render(<Chart />);
  const cell = screen.getByText('2024', {selector: 'span'});
  cell.parentElement!.focus();
  fireEvent.wheel(cell, {deltaY: -30});
  expect(cell).toHaveTextContent('2024');
  fireEvent.wheel(cell, {deltaY: -30});
  expect(cell).toHaveTextContent('2023');
  fireEvent.wheel(cell, {deltaY: 120});
  expect(cell).toHaveTextContent('2023');
  vi.advanceTimersByTime(500);
  fireEvent.wheel(cell, {deltaMode: 1, deltaY: 3});
  expect(cell).toHaveTextContent('2024');
});

it('swipes horizontally but ignores vertical touch scrolling and pinches', () => {
  render(<Chart />);
  const cell = screen.getByText('2024', {selector: 'span'});
  const start = {clientX: 120, clientY: 100};
  const end = {clientX: 20, clientY: 105};
  fireEvent.touchStart(cell, {touches: [start]});
  fireEvent.touchEnd(cell, {changedTouches: [{...end, clientY: 280}]});
  fireEvent.touchStart(cell, {touches: [start, end]});
  fireEvent.touchEnd(cell, {changedTouches: [end]});
  expect(cell).toHaveTextContent('2024');
  fireEvent.touchStart(cell, {touches: [start]});
  fireEvent.touchEnd(cell, {changedTouches: [end]});
  expect(cell).toHaveTextContent('2025');
});

it('keeps an unavailable group member distinct until corrected and reattaches the plot controls', () => {
  render(<Chart initial={-1}/>);
  const picker = screen.getByLabelText('Page member');
  expect(picker).toHaveDisplayValue('Unavailable');
  expect(screen.getByRole('button', {name: 'Previous page'})).toBeDisabled();
  expect(screen.getByRole('slider')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', {name: 'Next page'}));
  expect(picker).toHaveDisplayValue('2023');
  const cell = screen.getByText('2023', {selector: 'span'});
  fireEvent.click(cell);
  fireEvent.wheel(cell, {deltaY: 120});
  expect(picker).toHaveDisplayValue('2024');
});
