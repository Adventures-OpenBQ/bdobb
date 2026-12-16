// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { createContext, type ReactNode } from 'react';

// Card-owned controls shared by backend, local and linked table bodies.
export const TableFooterActions = createContext<{filter?: ReactNode; pivot?: ReactNode}>({});
