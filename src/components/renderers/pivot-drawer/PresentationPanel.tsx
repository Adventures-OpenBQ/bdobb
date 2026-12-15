// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useState } from 'react';
import { statementStyle, type Style } from '../../../lib/pivotPresentation/policy';

export const plainPivot: Style = Object.freeze({ ...statementStyle, lines: 'all', keepTotals: false });

type Props = {
  value: Style;
  plain: Style;
  grouped: boolean;
  expandable?: boolean;
  locked: boolean;
  onReset?: () => void;
  onChange: (style: Style) => void;
  onFoldAll: (closed: boolean) => void;
};

export function PresentationPanel({value, plain, grouped, expandable = grouped, locked, onReset, onChange, onFoldAll}: Props) {
  const matches = (style: Style) => (Object.keys(statementStyle) as (keyof Style)[]).every(key => value[key] === style[key]);
  const preset = !onReset && matches(plain) ? 'plain' : matches(statementStyle) ? 'statement' : 'custom';
  const toggle = (key: Exclude<keyof Style, 'lines'>, label: string) =>
    <label><input type="checkbox" role="switch" checked={value[key]} disabled={locked || (!grouped && key !== 'bold')}
      onChange={event => onChange({...value, [key]: event.target.checked})}/>{label}</label>;
  return <div className="pivot-presentation">
    <label>Preset<select disabled={locked} value={preset} onChange={event => {
      if (event.target.value === 'plain' && onReset) onReset();
      else onChange(event.target.value === 'plain' ? plain : statementStyle);
    }}>
      <option value="plain">Plain Pivot</option><option value="statement">Statement</option>
      {preset === 'custom' && <option disabled value="custom">Custom</option>}
    </select></label>
    {!grouped && <p>Add a row group to enable indentation and section controls.</p>}
    <div>
      {toggle('collapsible', 'Collapsible sections')}
      <button type="button" disabled={locked || !expandable || !value.collapsible} onClick={() => onFoldAll(false)}>Expand all</button>
      <button type="button" disabled={locked || !expandable || !value.collapsible} onClick={() => onFoldAll(true)}>Collapse all</button>
    </div>
    <div>{toggle('indent', 'Indent details')}{toggle('bold', 'Bold totals')}</div>
    {toggle('keepTotals', 'Keep totals visible when collapsed')}
    <label>Horizontal lines<select disabled={locked} value={value.lines} onChange={event => onChange({...value, lines: event.target.value as Style['lines']})}>
      <option value="none">None</option><option value="sections">Sections and totals</option><option value="all">Every row</option>
    </select></label>
  </div>;
}

// Keep the controlled fields on the last published card until the write succeeds.
export function SavedPresentation({onChange, onFoldAll, onReset, ...props}: Omit<Props, 'onChange'|'onFoldAll'|'onReset'> & {
  onReset?: () => Promise<void>;
  onChange: (style: Style) => Promise<void>;
  onFoldAll: (closed: boolean) => Promise<void> | void;
}) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function save(write: () => Promise<void> | void) {
    setFailed(false);
    setPending(true);
    try { await write(); }
    catch { setFailed(true); }
    finally { setPending(false); }
  }
  return <>
    <PresentationPanel {...props} locked={props.locked || pending}
      onReset={onReset && (() => void save(onReset))}
      onChange={style => void save(() => onChange(style))}
      onFoldAll={closed => void save(() => onFoldAll(closed))}/>
    {failed && <p role="alert">Could not save presentation. Try again.</p>}
  </>;
}
