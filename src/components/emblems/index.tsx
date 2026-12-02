import type { ComponentType } from 'react';
import { useActiveSkin } from '../../lib/activeSkin';
import { useEmblemData } from './useEmblemData';
import type { EmblemProps } from './types';
import Tree from './Tree';
import Paper from './Paper';
import Grimoire from './Grimoire';
import Pop from './Pop';
import Arcade from './Arcade';
import Sumi from './Sumi';
import Bauhaus from './Bauhaus';
import Riso from './Riso';
import Blueprint from './Blueprint';
import Swiss from './Swiss';
import Collage from './Collage';
import Rings from './Rings';
import Cyberpunk from './Cyberpunk';
import './emblems.css';

const EMBLEMS: Record<string, ComponentType<EmblemProps>> = {
  canopy: Tree, paper: Paper, grimoire: Grimoire, pop: Pop, arcade: Arcade, sumi: Sumi, bauhaus: Bauhaus,
  riso: Riso, blueprint: Blueprint, swiss: Swiss, collage: Collage, rings: Rings, cyberpunk: Cyberpunk,
};

/** The Today hero's signature art. Each skin owns its emblem; the data is the user's real progress. */
export default function HeroEmblem({ onOpen }: { onOpen?: () => void }) {
  const skin = useActiveSkin();
  const data = useEmblemData();
  const Emblem = EMBLEMS[skin] ?? Tree;
  if (!onOpen) return <div className="hero-tree" data-emblem={skin}><Emblem data={data} /></div>;
  return (
    <button type="button" className="hero-tree hero-tree-btn" data-emblem={skin} onClick={onOpen} aria-label={`Level ${data.level}. Open your stats`} data-testid="hero-emblem">
      <Emblem data={data} />
      <span className="hero-tap">Stats</span>
    </button>
  );
}

/** The same per-skin emblem at any size, for screens other than the Today hero (it fills its container's width). */
export function SkinEmblem({ className = '' }: { className?: string }) {
  const skin = useActiveSkin();
  const data = useEmblemData();
  const Emblem = EMBLEMS[skin] ?? Tree;
  return <div className={`emb-box ${className}`} data-emblem={skin}><Emblem data={data} /></div>;
}
