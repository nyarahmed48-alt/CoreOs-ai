import type { PowerKind } from '../game/power';
import type { LevelId } from './levels';

export type Mood = 'calm' | 'happy' | 'angry' | 'sad' | 'shock';
export type Emblem = 'shield' | 'swirl' | 'bolt' | 'star';

export interface Persona {
  color: string; ink: string; emblem: Emblem;
  signature: PowerKind;
  intro: string;
  /** Things they say, by moment. Playful, never nasty. */
  win: string[]; lose: string[]; power: string[]; burned: string[]; push: string[]; ahead: string[]; gamePoint: string[];
  won: string; beaten: string;
}

export const PERSONAS: Record<LevelId, Persona> = {
  easy: {
    color: '#1f9e74', ink: '#f3ffe9', emblem: 'shield', signature: 'ghost',
    intro: 'Hi! Be gentle, I just had lunch.',
    win: ['Wait, that went in?', 'Mum, did you see that?', 'I meant to do that.', 'One for Pim!'],
    lose: ['Lucky.', 'The sun was in my eyes.', 'Nice one!', 'I almost had it.', 'My shoelace!'],
    power: ['Now you see it...', 'Boo!'], burned: ['That was on fire!', 'Is that allowed?'],
    push: ['Okay, now I am trying.', 'Snack break is over.'], ahead: ['Am I winning? Me?', 'This is my best day.'],
    gamePoint: ['Do not panic, Pim.', 'Deep breaths.'], won: 'I won? I never win!', beaten: 'Good game. Teach me that?',
  },
  medium: {
    color: '#7a35d6', ink: '#ffe08a', emblem: 'swirl', signature: 'curve',
    intro: 'Watch the ball. No, the other way.',
    win: ['Dizzy yet?', 'It curves. They always forget.', 'Round and round.', 'Too much spin for you?'],
    lose: ['Hm. You read that.', 'Fine, have that one.', 'I was testing you.', 'Rude.'],
    power: ['Try to follow this.', 'Bend it.'], burned: ['Hey, my trick!', 'Okay, wow.'],
    push: ['Time for the good spins.', 'No more warm-up.'], ahead: ['Want a hint?', 'You are chasing shadows.'],
    gamePoint: ['One more twist.', 'Stay loose.'], won: 'Spin always wins.', beaten: 'You unspun me. Respect.',
  },
  hard: {
    color: '#ffc21a', ink: '#1a0b02', emblem: 'bolt', signature: 'fire',
    intro: 'I hit hard. You should duck.',
    win: ['Too slow!', 'Did you blink?', 'Bang.', 'Next!'],
    lose: ['Again. Faster.', 'That will not happen twice.', 'Pff. Lucky.', 'You got a hand on it, huh.'],
    power: ['Catch this!', 'Full power!'], burned: ['Ow.', 'Who taught you that?'],
    push: ['Now you made me angry.', 'Gloves off.'], ahead: ['Should I use my other hand?', 'Warm-up is going well.'],
    gamePoint: ['Finish it.', 'No fear.'], won: 'Told you to duck.', beaten: 'Rematch. Right now.',
  },
  pro: {
    color: '#e9eef8', ink: '#6e4d00', emblem: 'star', signature: 'fire',
    intro: 'Show me something I have not seen.',
    win: ['As expected.', 'You leaned left.', 'Two shots ago, that was over.', 'Predictable.'],
    lose: ['Interesting.', 'Good. Again.', 'I will remember that.', 'Hm!'],
    power: ['Lesson one.', 'Pay attention.'], burned: ['Now that is new.', 'Finally, a match.'],
    push: ['You have my attention.', 'Very well. Properly, then.'], ahead: ['You are thinking too much.', 'Breathe.'],
    gamePoint: ['This is the fun part.', 'Focus.'], won: 'Come back when you are ready.', beaten: 'The cup suits you.',
  },
};
