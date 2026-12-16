// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useContext, type ReactNode } from 'react';
import { TableFooterActions } from './TableFooterActions';

type Props = {
  summary: string;
  tableHidden: boolean;
  children?: ReactNode;
  navigation?: ReactNode;
};

export function PivotFooterStrip({summary, tableHidden, children, navigation}: Props) {
  const {filter, pivot} = useContext(TableFooterActions);
  return (
    <div className="pivot-footer-strip">
      {!tableHidden && children}
      {filter}
      {!tableHidden && navigation}
      <span className="pivot-footer-summary" title={summary}>{summary}</span>
      {pivot}
    </div>
  );
}
