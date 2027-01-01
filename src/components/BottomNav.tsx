import { Award, BarChart3, CalendarDays, Link2, Trophy } from 'lucide-react';

export type MainScreen =
  | 'games'
  | 'match'
  | 'standings'
  | 'leaders'
  | 'team'
  | 'person'
  | 'scouting'
  | 'matchup';

interface BottomNavProps {
  screen: MainScreen;
  onChangeScreen: (screen: MainScreen) => void;
  onOpenUrlModal: () => void;
}

export function BottomNav({
  screen,
  onChangeScreen,
  onOpenUrlModal,
}: BottomNavProps) {
  return (
    <div className="bottom-nav-wrap">
      <nav className="bottom-nav" aria-label="Primary Navigation">
        <button
          type="button"
          className={`bottom-nav-btn ${screen === 'games' ? 'active' : ''}`}
          onClick={() => onChangeScreen('games')}
        >
          <CalendarDays size={18} />
          <span>Games</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-btn ${screen === 'match' ? 'active' : ''}`}
          onClick={() => onChangeScreen('match')}
        >
          <BarChart3 size={18} />
          <span>Box Score</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-btn ${screen === 'standings' ? 'active' : ''}`}
          onClick={() => onChangeScreen('standings')}
        >
          <Trophy size={18} />
          <span>Table</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-btn ${screen === 'leaders' ? 'active' : ''}`}
          onClick={() => onChangeScreen('leaders')}
        >
          <Award size={18} />
          <span>Leaders</span>
        </button>

        <button
          type="button"
          className="bottom-nav-btn"
          onClick={onOpenUrlModal}
        >
          <Link2 size={18} />
          <span>URL</span>
        </button>
      </nav>
    </div>
  );
}
