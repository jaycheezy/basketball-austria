import { Award, BarChart3, CalendarDays, Trophy } from 'lucide-react';
import { useI18n } from '../i18n';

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
}

export function BottomNav({
  screen,
  onChangeScreen,
}: BottomNavProps) {
  const { msg } = useI18n();

  return (
    <div className="bottom-nav-wrap">
      <nav
        className="bottom-nav"
        aria-label={msg('Primary Navigation', 'Hauptnavigation')}
      >
        <button
          type="button"
          className={`bottom-nav-btn ${screen === 'games' ? 'active' : ''}`}
          onClick={() => onChangeScreen('games')}
        >
          <CalendarDays size={18} />
          <span>{msg('Games', 'Spiele')}</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-btn ${screen === 'match' ? 'active' : ''}`}
          onClick={() => onChangeScreen('match')}
        >
          <BarChart3 size={18} />
          <span>{msg('Box Score', 'Boxscore')}</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-btn ${screen === 'standings' ? 'active' : ''}`}
          onClick={() => onChangeScreen('standings')}
        >
          <Trophy size={18} />
          <span>{msg('Table', 'Tabelle')}</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-btn ${screen === 'leaders' ? 'active' : ''}`}
          onClick={() => onChangeScreen('leaders')}
        >
          <Award size={18} />
          <span>{msg('Leaders', 'Leader')}</span>
        </button>
      </nav>
    </div>
  );
}
