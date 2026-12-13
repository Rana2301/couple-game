import * as ludo from './ludo.js';
import * as quiz from './quiz.js';
import * as uno from './uno.js';
import * as connect4 from './connect4.js';
import * as truthOrDare from './truthOrDare.js';
import * as snakesAndLadders from './snakesAndLadders.js';

export const GAMES = {
  ludo: {
    id: 'ludo',
    name: 'Couple Ludo',
    subtitle: '2-player head-to-head race on opposite corners',
    engine: ludo
  },
  quiz: {
    id: 'quiz',
    name: 'Partner Quiz',
    subtitle: 'Test how well you know each other & check your sync %',
    engine: quiz
  },
  uno: {
    id: 'uno',
    name: 'Couple UNO',
    subtitle: 'Private hands, Skip/Reverse combos, Wild +4 & UNO callouts',
    engine: uno
  },
  connect4: {
    id: 'connect4',
    name: 'Connect Four',
    subtitle: 'Classic 4-in-a-row duo strategy battle',
    engine: connect4
  },
  truth_dare: {
    id: 'truth_dare',
    name: 'Truth or Dare',
    subtitle: 'Romantic & playful couple prompts live on video call',
    engine: truthOrDare
  },
  snakes_ladders: {
    id: 'snakes_ladders',
    name: 'Snakes & Ladders',
    subtitle: '2-player race to tile 100 with ladders & snakes',
    engine: snakesAndLadders
  }
};

export function isValidGameType(gameType) {
  return typeof gameType === 'string' && Object.prototype.hasOwnProperty.call(GAMES, gameType);
}
