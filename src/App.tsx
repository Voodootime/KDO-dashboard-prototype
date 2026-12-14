/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { LogDashboardProvider } from './context/LogDashboardContext';
import { WorkspaceShell } from './components/WorkspaceShell';

export default function App() {
  return (
    <LogDashboardProvider>
      <WorkspaceShell />
    </LogDashboardProvider>
  );
}
