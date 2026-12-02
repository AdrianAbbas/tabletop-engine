import { PlayerDisplayPanel } from './PlayerDisplayPanel';

export function App() {
  return (
    <main className="dm-shell" data-testid="dm-window">
      <header className="dm-header">
        <h1 className="dm-title">Tabletop Engine</h1>
      </header>
      <PlayerDisplayPanel />
    </main>
  );
}
