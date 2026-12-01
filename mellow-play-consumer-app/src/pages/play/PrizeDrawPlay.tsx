import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Bell, FlaskConical, Gift, Music } from 'lucide-react';
import './play.css';
import { Scene, PickInfo } from './scene';
import type { Stage3D } from './stage3d';
import { GameAudio } from './audio';
import { getTheme, DrawTheme, Lang } from './themes';
import { drawApi, toDrawError, newIdempotencyKey, DrawConfig, DrawCategory, DrawResult } from './api';
import logo from '../../assets/ui/logo.svg';

/**
 * Prize draw — the player's side.
 *
 * Flow: [PIN] → pick a category → tap a falling gift → open it → reveal →
 * draw again / change category / finish.
 *
 * Nothing about prizes exists on this device until a draw has happened: the
 * server decides the prize, the tier and the stock, and this page only ever
 * receives the one result it asked for. The tension animation and the request
 * run side by side, and the reveal waits for both — a fast reply never skips
 * the build-up, and a slow one just keeps the box shaking.
 */

type Phase =
  | 'boot' | 'closed' | 'error' | 'expired' | 'pin' | 'categories'
  | 'pick' | 'ready' | 'opening' | 'reveal' | 'exhausted';

const MIN_TENSION_MS = 1500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const store = {
  get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k: string) => { try { sessionStorage.removeItem(k); } catch { /* private mode */ } },
};

const local = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};

const isStandalone = () =>
  typeof window !== 'undefined' &&
  (!!(navigator as any).standalone || (!!window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));

// iPadOS Safari reports itself as a Mac, so a touch screen is the tell.
const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

const canFullscreen = () =>
  typeof document !== 'undefined' && !!(document.documentElement.requestFullscreen || (document.documentElement as any).webkitRequestFullscreen);

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const PrizeDrawPlay: React.FC = () => {
  const { code = '' } = useParams<{ code: string }>();
  const [searchParams] = useSearchParams();
  const isTestParam = searchParams.get('test') === '1';
  const testTokenParam = searchParams.get('tt') || undefined;
  // Keep test sessions in sessionStorage under a separate key so they never
  // overwrite or reuse a live draw session on the same device.
  const tokenKey = isTestParam ? `draw_test_session:${code}` : `draw_session:${code}`;
  const tokenStore = isTestParam ? store : local;

  const [theme, setTheme] = useState<DrawTheme>(() => getTheme(null));
  const [themeConfig, setThemeConfig] = useState<any>(null);
  const [phase, setPhase] = useState<Phase>('boot');
  const [config, setConfig] = useState<DrawConfig | null>(null);
  const [category, setCategory] = useState<DrawCategory | null>(null);
  const [picked, setPicked] = useState<PickInfo | null>(null);
  const [result, setResult] = useState<DrawResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [nickname, setNickname] = useState(() => store.get('draw_nickname') || '');
  const [thanks, setThanks] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [tapCount, setTapCount] = useState(0);
  const [revealActionsReady, setRevealActionsReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [musicOn, setMusicOn] = useState(() => local.get('draw_music') !== '0');
  const [sfxOn, setSfxOn] = useState(() => local.get('draw_sfx') !== '0');
  // 'loading' while the 3D models download; 'off' = no WebGL / load failed -> the 2D sprites take over.
  const [hintOpen, setHintOpen] = useState(() => isIOS() && !isStandalone() && local.get('draw_install_dismissed') !== '1');
  const [fsAvailable] = useState(() => !isStandalone() && canFullscreen());
  const [mode3d, setMode3d] = useState<'loading' | 'on' | 'off'>('loading');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvas3dRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<GameAudio | null>(null);
  const stage3dRef = useRef<Stage3D | null>(null);
  const sceneRef = useRef<Scene | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const tokenRef = useRef<string | null>(null);
  const aliveRef = useRef(true);
  // Locks live in refs, not state: a second tap in the same frame must see the
  // lock before React has re-rendered.
  const pickLock = useRef(false);
  const openLock = useRef(false);
  const keyRef = useRef('');
  const tapCountRef = useRef(0);
  const targetTapsRef = useRef(7);
  const pickHandler = useRef<(i: PickInfo) => void>(() => {});

  // Language: Thai by default (the events are Thai), remembered on this device once changed.
  const [lang, setLangState] = useState<Lang>(() => (local.get('draw_lang') === 'en' ? 'en' : 'th'));
  const setLang = (l: Lang) => { setLangState(l); local.set('draw_lang', l); };
  const T = theme.text[lang];

  // ---- page hygiene: private link, never indexed, installable full screen ----------
  useEffect(() => {
    aliveRef.current = true;
    const restore: (() => void)[] = [];
    const head = document.head;

    const addMeta = (name: string, content: string) => {
      const m = document.createElement('meta');
      m.name = name; m.content = content;
      head.appendChild(m);
      restore.push(() => m.remove());
    };
    const setMeta = (name: string, content: string) => {
      const el = head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
      if (!el) { addMeta(name, content); return; }
      const prev = el.content; el.content = content;
      restore.push(() => { el.content = prev; });
    };

    addMeta('robots', 'noindex,nofollow');

    // "Add to Home Screen" for just this route: these are set while the game is open and put
    // back afterwards, so the rest of the site never becomes a standalone app by accident.
    setMeta('apple-mobile-web-app-capable', 'yes');
    setMeta('mobile-web-app-capable', 'yes');
    setMeta('apple-mobile-web-app-status-bar-style', 'black-translucent');
    setMeta('apple-mobile-web-app-title', 'จับรางวัล');
    setMeta('theme-color', '#0b1d4a');
    // viewport-fit=cover lets the scene run under the notch / rounded corners; the UI layer
    // keeps clear of them with safe-area insets (play.css).
    const vp = head.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (vp) {
      const prev = vp.content;
      if (!/viewport-fit/.test(prev)) vp.content = `${prev}, viewport-fit=cover`;
      restore.push(() => { vp.content = prev; });
    }
    // This link's own manifest (see functions/play/[code]/manifest.webmanifest.ts): its start_url
    // is this game, not the site's home page.
    const manifest = head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const prevHref = manifest?.getAttribute('href') ?? null;
    const link = manifest || (() => { const l = document.createElement('link'); l.rel = 'manifest'; head.appendChild(l); return l; })();
    link.setAttribute('href', `/play/${encodeURIComponent(code)}/manifest.webmanifest`);
    restore.push(() => { if (prevHref === null) link.remove(); else link.setAttribute('href', prevHref); });

    const prevTitle = document.title;
    document.title = 'Mellow Play';
    return () => { aliveRef.current = false; restore.forEach((f) => f()); document.title = prevTitle; };
  }, [code]);

  // ---- sound ----------------------------------------------------------------
  // Browsers only allow sound after a touch, so the engine is created now but starts on the first tap.
  useEffect(() => {
    const audio = new GameAudio(theme.audio?.songs ?? []);
    audio.setMusic(local.get('draw_music') !== '0');
    audio.setSfx(local.get('draw_sfx') !== '0');
    audioRef.current = audio;
    // Dev only: lets a test read the live output level.
    if (import.meta.env.DEV) (window as any).__audio = audio;
    const unlock = () => { audio.unlock(); };
    window.addEventListener('pointerdown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); audio.destroy(); audioRef.current = null; };
  }, [theme]);

  const toggleMusic = () => { const on = !musicOn; setMusicOn(on); local.set('draw_music', on ? '1' : '0'); audioRef.current?.setMusic(on); };
  const toggleSfx = () => { const on = !sfxOn; setSfxOn(on); local.set('draw_sfx', on ? '1' : '0'); audioRef.current?.setSfx(on); };

  // ---- entering ----------------------------------------------------------
  const enter = useCallback(async (token: string) => {
    const cfg = await drawApi.config(token);
    tokenRef.current = token;
    tokenStore.set(tokenKey, token);
    if (!aliveRef.current) return;
    setConfig(cfg);
    setThemeConfig(cfg.themeConfig ?? null);
    setTheme(getTheme(cfg.themeKey));
    setPhase('categories');
  }, [tokenKey, tokenStore]);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const info = await drawApi.info(code, { test: isTestParam, tt: testTokenParam });
        if (dead) return;
        setTheme(getTheme(info.themeKey));
        if (info.themeConfig) setThemeConfig(info.themeConfig);
        if (!info.open) { setPhase('closed'); return; }
        const saved = tokenStore.get(tokenKey);
        if (saved) {
          try { await enter(saved); return; } catch { tokenStore.del(tokenKey); }
        }
        if (dead) return;
        if (info.requiresPin) { setPhase('pin'); return; }
        await enter(await drawApi.verifyPin(code, '', { isTest: isTestParam, testToken: testTokenParam }));
      } catch (e) {
        if (dead) return;
        const de = toDrawError(e);
        setPhase(de.status === 404 || de.status === 403 ? 'closed' : 'error');
      }
    })();
    return () => { dead = true; };
  }, [code, enter, isTestParam, testTokenParam, tokenKey, tokenStore]);

  const submitPin = async () => {
    if (busy || !pin) return;
    setBusy(true); setPinError(null);
    try { await enter(await drawApi.verifyPin(code, pin, { isTest: isTestParam, testToken: testTokenParam })); }
    catch (e) {
      const de = toDrawError(e);
      // The server's own messages are Thai; show the player's language instead.
      setPinError(de.network ? T.retryNetwork : de.status === 401 ? T.pinWrong : de.status === 429 ? T.pinTooMany : de.status === 403 ? T.closed : T.genericError);
    } finally { if (aliveRef.current) setBusy(false); }
  };

  const refreshConfig = useCallback(async (): Promise<DrawConfig | null> => {
    if (!tokenRef.current) return null;
    try {
      const cfg = await drawApi.config(tokenRef.current);
      if (aliveRef.current) {
        setConfig(cfg);
        setThemeConfig(cfg.themeConfig ?? null);
      }
      return cfg;
    } catch (e) {
      const de = toDrawError(e);
      if (de.status === 401 || de.status === 403) { tokenStore.del(tokenKey); setPhase('expired'); }
      return null;
    }
  }, [tokenKey, tokenStore]);

  // ---- the canvas scene ------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scene = new Scene(canvas, theme, { reducedMotion: prefersReducedMotion() });
    scene.onPick = (info) => pickHandler.current(info);
    sceneRef.current = scene;
    scene.start();
    return () => { scene.destroy(); sceneRef.current = null; };
  }, [theme]);

  const use3d = mode3d === 'on';

  // ---- the 3D stage (loaded on demand; falls back to the 2D sprites) ----
  useEffect(() => {
    let dead = false;
    let stage: Stage3D | null = null;
    setMode3d('loading');
    (async () => {
      const cfg = theme.stage3d;
      const canvas = canvas3dRef.current;
      try {
        const mod = await import('./stage3d');
        if (!cfg || !canvas || !mod.Stage3D.supported()) throw new Error('3d unavailable');
        const created = await Promise.race([
          mod.Stage3D.create(canvas, cfg, { reducedMotion: prefersReducedMotion() }),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('3d load timeout')), 20000)),
        ]);
        if (dead) { created.destroy(); return; }
        stage = created;
        stage.onPick = (p) => pickHandler.current({ x: p.x, y: p.y, size: 0, paletteIndex: p.model });
        stage.onFlyerTrail = (info) => sceneRef.current?.emitCometTrail(info.x, info.y, info.dir, info.scalePx, info.dt);
        stage.onTreeTap = (info) => {
          audioRef.current?.tree();
          sceneRef.current?.treeSparkle(info.x, info.y, info.topX, info.topY);
        };
        stage.onCharacterTap = (info) => {
          audioRef.current?.click();
          sceneRef.current?.santaSparkle(info.x, info.y);
        };
        stage.onSnowmanTap = (info) => {
          audioRef.current?.snowman();
          sceneRef.current?.snowmanSparkle(info.x, info.y);
        };
        stage.start();
        stage3dRef.current = stage;
        // Dev only: lets a test read draw calls / triangles.
        if (import.meta.env.DEV) (window as any).__stage3d = stage;
        setMode3d('on');
      } catch {
        if (!dead) setMode3d('off');
      }
    })();
    return () => { dead = true; stage?.destroy(); stage3dRef.current = null; };
  }, [theme]);

  useEffect(() => {
    sceneRef.current?.setMode(phase === 'pick' && mode3d === 'off' ? 'browse' : 'idle');
    const stage = stage3dRef.current;
    if (stage) {
      stage.setMode(phase === 'pick' ? 'browse' : 'idle');
      if (phase !== 'pick' && phase !== 'ready' && phase !== 'opening' && phase !== 'reveal') stage.clearHero();
    }
  }, [phase, theme, mode3d]);

  const stageCentre = useCallback(() => {
    const c3 = stage3dRef.current?.heroCentre();
    if (c3) return c3;
    const r = stageRef.current?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  }, []);

  // Sparkles gather around the box: gently while it waits, hard while it opens.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (phase === 'ready' || phase === 'opening') {
      const c = stageCentre();
      scene.setAura(c.x, c.y, phase === 'opening' ? 1 : 0.22);
    } else scene.setAura(0, 0, 0);
    stage3dRef.current?.setTension(phase === 'opening' ? 1 : 0);
  }, [phase, theme, stageCentre, mode3d]);

  // The reveal: burst shortly after the box pops, shake the screen for the big one.
  // Keep the action buttons unclickable until the 5s showcase delay finishes so
  // excited taps cannot accidentally skip seeing the prize.
  useEffect(() => {
    if (phase !== 'reveal' || !result) {
      setRevealActionsReady(false);
      return;
    }
    setRevealActionsReady(false);
    const tier = result.prize.tier;
    const c = stageCentre();
    audioRef.current?.reveal(tier);
    stage3dRef.current?.popHero();
    stage3dRef.current?.cheer();
    const t1 = setTimeout(() => sceneRef.current?.burst(c.x, c.y, tier), 160);
    const tReady = setTimeout(() => setRevealActionsReady(true), 5000);
    let t2: ReturnType<typeof setTimeout> | undefined;
    if (tier === 'SPECIAL' && !prefersReducedMotion()) {
      setShaking(true);
      t2 = setTimeout(() => setShaking(false), 950);
    }
    return () => { clearTimeout(t1); clearTimeout(tReady); if (t2) clearTimeout(t2); setShaking(false); };
  }, [phase, result, stageCentre]);

  // The tapped gift glides from where it was caught to the middle of the screen.
  useLayoutEffect(() => {
    if (phase !== 'ready' || !picked || !stageRef.current || prefersReducedMotion() || stage3dRef.current) return;
    const el = stageRef.current;
    const r = el.getBoundingClientRect();
    const dx = picked.x - (r.left + r.width / 2);
    const dy = picked.y - (r.top + r.height / 2);
    const s0 = picked.size / r.width;
    const anim = el.animate(
      [{ transform: `translate3d(${dx}px, ${dy}px, 0) scale(${s0})` }, { transform: 'translate3d(0, 0, 0) scale(1)' }],
      { duration: 620, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.15)' },
    );
    return () => anim.cancel();
    // Only when a gift is newly picked, not when the phase flips ready ↔ opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);

  // 3D: the centre-stage gift rests where the (invisible) DOM anchor sits, so the
  // Open button's layout is identical with or without WebGL.
  useLayoutEffect(() => {
    const stage = stage3dRef.current;
    if (!stage || (phase !== 'ready' && phase !== 'opening') || !stageRef.current) return;
    const apply = () => {
      const r = stageRef.current?.getBoundingClientRect();
      if (r) stage.setHeroRect({ left: r.left, top: r.top, width: r.width, height: r.height });
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, [phase, picked, mode3d]);

  // ---- gameplay ---------------------------------------------------------
  pickHandler.current = (info) => {
    if (pickLock.current) return;
    pickLock.current = true;
    keyRef.current = newIdempotencyKey(); // one key per gift: retries and double-taps share it
    tapCountRef.current = 0;
    targetTapsRef.current = 5 + Math.floor(Math.random() * 6); // random 5–10 taps to crack open
    setTapCount(0);
    audioRef.current?.pick();
    setNotice(null);
    setPicked(info);
    setPhase('ready');
  };

  const chooseCategory = (cat: DrawCategory) => {
    if (!cat.available) return;
    audioRef.current?.click();
    store.set('draw_nickname', nickname.trim());
    setThanks(false);
    setCategory(cat);
    pickLock.current = false; openLock.current = false;
    tapCountRef.current = 0; setTapCount(0);
    setPicked(null); setResult(null); setNotice(null);
    setPhase('pick');
  };

  // Changing your mind: only triggered via the Change button; a picked-but-unopened box
  // costs nothing and can be handed back before it is opened.
  const cancelPick = () => {
    if (phase !== 'ready' || openLock.current) return;
    audioRef.current?.release();
    pickLock.current = false;
    tapCountRef.current = 0; setTapCount(0);
    setPicked(null); setNotice(null);
    setPhase('pick');
  };

  const playOnce = async () => {
    const body = { categoryId: category!.id, idempotencyKey: keyRef.current, nickname: nickname.trim() || undefined };
    for (let attempt = 0; ; attempt++) {
      try { return await drawApi.play(tokenRef.current!, body); }
      catch (e) {
        const de = toDrawError(e);
        // A dropped connection may or may not have reached the server. Same key,
        // so asking again can only ever return the same prize.
        if (de.network && attempt === 0) { await sleep(1200); continue; }
        throw de;
      }
    }
  };

  const openGift = async () => {
    if (openLock.current || !category || !tokenRef.current) return;
    openLock.current = true;
    setNotice(null);
    const c = stageCentre();
    audioRef.current?.crack();
    sceneRef.current?.crackBurst(c.x, c.y);
    setPhase('opening');
    audioRef.current?.tensionStart();
    const started = Date.now();
    try {
      const res = await playOnce();
      const wait = MIN_TENSION_MS - (Date.now() - started);
      if (wait > 0) await sleep(wait);
      if (!aliveRef.current) return;
      setResult(res);
      setPhase('reveal');
    } catch (de: any) {
      if (!aliveRef.current) return;
      audioRef.current?.tensionStop();
      if (de.code === 'CATEGORY_EXHAUSTED') { refreshConfig(); setPhase('exhausted'); return; }
      if (de.status === 401 || de.status === 403) { tokenStore.del(tokenKey); setPhase('expired'); return; }
      // Slow Wi-Fi, a busy server: the box calms down and can be opened again.
      openLock.current = false;
      tapCountRef.current = 0; setTapCount(0);
      stage3dRef.current?.setTension(0);
      audioRef.current?.error();
      setNotice(de.network || de.code === 'BUSY' ? T.retryNetwork : T.genericError);
      setPhase('ready');
    }
  };

  const tapGift = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== 'ready' || openLock.current) return;
    const next = tapCountRef.current + 1;
    tapCountRef.current = next;
    setTapCount(next);
    const target = targetTapsRef.current;
    const progress = Math.min(1, next / target);
    const c = stageCentre();
    const tx = e.clientX || c.x;
    const ty = e.clientY || c.y;

    if (next >= target) {
      openGift();
      return;
    }

    audioRef.current?.tap(progress);
    stage3dRef.current?.pulseHero(progress);
    sceneRef.current?.tapBurst(tx, ty, progress);
    sceneRef.current?.setAura(c.x, c.y, 0.22 + progress * 0.68);

    if (!stage3dRef.current && stageRef.current && !prefersReducedMotion()) {
      const tilt = (next % 2 === 0 ? 1 : -1) * (6 + progress * 8);
      stageRef.current.animate(
        [
          { transform: 'scale(1)' },
          { transform: `scale(1.16, 0.85) rotate(${tilt}deg)` },
          { transform: `scale(0.95, 1.07) rotate(${-tilt * 0.45}deg)` },
          { transform: 'scale(1)' },
        ],
        { duration: 220, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.2)' },
      );
    }
  };

  const nextRound = async () => {
    if (busy) return;
    audioRef.current?.click();
    setBusy(true);
    const cfg = await refreshConfig();
    if (!aliveRef.current) return;
    setBusy(false);
    const fresh = cfg?.categories.find((c) => c.id === category?.id);
    if (cfg && (!fresh || !fresh.available)) { setPhase('exhausted'); return; }
    if (fresh) setCategory(fresh);
    pickLock.current = false; openLock.current = false;
    tapCountRef.current = 0; setTapCount(0);
    setPicked(null); setResult(null);
    setPhase('pick');
  };

  const backToCategories = async (finished: boolean) => {
    if (busy) return;
    audioRef.current?.click();
    setBusy(true);
    await refreshConfig();
    if (!aliveRef.current) return;
    setBusy(false);
    if (finished) { setNickname(''); store.del('draw_nickname'); setThanks(true); }
    pickLock.current = false; openLock.current = false;
    tapCountRef.current = 0; setTapCount(0);
    setPicked(null); setResult(null); setCategory(null);
    setPhase((p) => (p === 'expired' ? p : 'categories'));
  };

  // ---- render ------------------------------------------------------------
  const giftSrc = useMemo(
    () => (picked && sceneRef.current ? sceneRef.current.giftUrl(picked.paletteIndex) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picked, theme],
  );
  const Santa = theme.Character;
  const soundControls = (
    <div className="flex gap-2" style={{ pointerEvents: 'auto' }}>
      <button className="draw-round" data-off={!musicOn} aria-pressed={musicOn} aria-label={T.soundMusic} title={T.soundMusic} onClick={toggleMusic}>
        <Music size={18} strokeWidth={2.4} aria-hidden="true" />
      </button>
      <button className="draw-round" data-off={!sfxOn} aria-pressed={sfxOn} aria-label={T.soundEffects} title={T.soundEffects} onClick={toggleSfx}>
        <Bell size={18} strokeWidth={2.4} aria-hidden="true" />
      </button>
    </div>
  );
  const activeThemeConfig = config?.themeConfig ?? themeConfig;
  const title = activeThemeConfig?.title || T.title;
  const backgroundLogoUrl = typeof activeThemeConfig?.backgroundLogoUrl === 'string' && activeThemeConfig.backgroundLogoUrl.trim()
    ? activeThemeConfig.backgroundLogoUrl.trim()
    : null;
  const special = result?.prize.tier === 'SPECIAL';
  const isTest = isTestParam || !!config?.isTest || !!result?.isTest;

  const brandLogo = (variant: 'hero' | 'scene') => (
    <div
      className={
        variant === 'hero'
          ? 'inline-flex items-center justify-center rounded-full bg-white/95 px-6 py-2.5 shadow-[0_6px_20px_rgba(0,0,0,0.28)] ring-2 ring-white/50'
          : 'inline-flex items-center justify-center rounded-full bg-white/95 px-4 sm:px-5 py-1.5 sm:py-2 shadow-[0_4px_14px_rgba(0,0,0,0.3)] ring-1 ring-white/60'
      }
    >
      <img
        src={logo}
        alt="Mellow Play"
        draggable={false}
        className={variant === 'hero' ? 'h-14 sm:h-[60px] w-auto select-none' : 'h-10 sm:h-12 w-auto select-none'}
      />
    </div>
  );

  const testBadge = isTest ? (
    <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-400/95 px-3.5 py-1.5 text-xs sm:text-sm font-extrabold text-amber-950 shadow-[0_4px_14px_rgba(0,0,0,0.3)]">
      <FlaskConical size={15} strokeWidth={2.5} aria-hidden="true" />
      <span>{T.testModeBadge}</span>
    </div>
  ) : null;

  const message = (text: string, retry?: boolean) => (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-6 pt-14 text-center">
      {testBadge}
      {brandLogo('hero')}
      {!use3d && <Santa className="w-36 draw-bob" />}
      <p className="text-xl font-bold drop-shadow">{text}</p>
      {retry && <button className="draw-btn" onClick={() => window.location.reload()}>{T.retry}</button>}
    </div>
  );

  return (
    <div className={`draw-root ${shaking ? 'screen-shake' : ''}`} lang={lang} style={{ background: theme.background }}>
      <div className="draw-layer" style={{ pointerEvents: 'none', zIndex: 0 }}>
        <theme.Backdrop />
        {backgroundLogoUrl && (
          <div
            className="absolute left-1/2 flex items-center justify-center transition-opacity duration-500"
            style={{
              top: '44%',
              transform: 'translate(-50%, -50%)',
              // 62vw x 48vh (~29.8% of viewport area) keeps the event logo at 30% of the background space.
              width: '62vw',
              height: '48vh',
              opacity: phase === 'pick' ? 0.88 : 0.38,
            }}
          >
            <div
              className="absolute inset-0"
              style={{
                background: 'radial-gradient(circle, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0) 68%)',
                pointerEvents: 'none',
              }}
            />
            <img
              src={backgroundLogoUrl}
              alt=""
              draggable={false}
              className="relative h-full w-full object-contain select-none"
              style={{ filter: 'drop-shadow(0 8px 24px rgba(0, 0, 0, 0.3))' }}
            />
          </div>
        )}
      </div>
      <canvas ref={canvas3dRef} className="draw-layer" style={{ zIndex: 1, display: mode3d === 'off' ? 'none' : undefined }} />
      <canvas ref={canvasRef} className="draw-layer" style={{ zIndex: 2, pointerEvents: use3d ? 'none' : undefined }} />

      <div className="draw-ui" style={{ zIndex: 10 }}>
        {(phase === 'pin' || phase === 'categories' || phase === 'closed' || phase === 'expired' || phase === 'error' || phase === 'exhausted') && (
          <div className="absolute right-3 top-3 flex overflow-hidden rounded-full border-2 border-white/80"
            style={{ zIndex: 5, background: 'rgba(20, 30, 90, 0.78)', boxShadow: '0 4px 14px rgba(0,0,0,0.35)' }} role="group" aria-label="Language">
            {(['th', 'en'] as Lang[]).map((l) => (
              <button key={l} onClick={() => { audioRef.current?.click(); setLang(l); }} aria-pressed={lang === l}
                className="px-4 py-1.5 text-sm font-bold"
                style={{ color: lang === l ? '#3b2a00' : '#fff', background: lang === l ? 'linear-gradient(180deg,#ffd25a,#f0a000)' : 'transparent', border: 0, cursor: 'pointer' }}>
                {l === 'th' ? 'ไทย' : 'EN'}
              </button>
            ))}
          </div>
        )}
        {phase !== 'boot' && phase !== 'pick' && (
          <div className="absolute left-1/2 top-3 -translate-x-1/2" style={{ zIndex: 5 }}>{soundControls}</div>
        )}
        {(phase === 'ready' || phase === 'opening' || phase === 'reveal') && (
          <div className="absolute right-3 top-3" style={{ zIndex: 5, pointerEvents: 'none' }}>
            {brandLogo('scene')}
          </div>
        )}
        {(phase === 'ready' || phase === 'opening') && testBadge && (
          <div className="absolute left-1/2 top-16 -translate-x-1/2 whitespace-nowrap" style={{ zIndex: 5, pointerEvents: 'none' }}>
            {testBadge}
          </div>
        )}
        {phase !== 'boot' && mode3d === 'loading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3" style={{ pointerEvents: 'none' }}>
            <div className="draw-spinner" />
          </div>
        )}
        {phase === 'boot' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4" style={{ pointerEvents: 'none' }}>
            {testBadge}
            {brandLogo('hero')}
            <div className="draw-spinner" />
          </div>
        )}
        {phase === 'closed' && message(T.closed)}
        {phase === 'expired' && message(T.expired)}
        {phase === 'error' && message(T.retryNetwork, true)}

        {phase === 'pin' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 pt-14">
            {testBadge}
            {brandLogo('hero')}
            {!use3d && <Santa className="w-32 draw-bob" />}
            <div className="draw-card w-full max-w-xs p-6 text-center">
              <p className="text-xl font-bold mb-4">{T.pinTitle}</p>
              <input
                type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} autoFocus
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Enter') submitPin(); }}
                className="w-full text-center text-3xl tracking-[0.4em] rounded-2xl py-3 text-slate-800 outline-none"
              />
              {pinError && <p className="mt-3 text-sm font-semibold text-yellow-200">{pinError}</p>}
              <button className="draw-btn mt-5 w-full" disabled={busy || pin.length < 4} onClick={submitPin}>{T.enter}</button>
            </div>
          </div>
        )}

        {phase === 'categories' && config && (
          <div className="absolute inset-0 overflow-y-auto" style={{ pointerEvents: 'auto' }}>
            <div className="mx-auto flex min-h-full w-full max-w-md flex-col items-center gap-4 px-5 pt-16 pb-8 sm:pt-10">
              {testBadge}
              {brandLogo('hero')}
              {!use3d && <Santa className="w-32 draw-bob" />}
              <h1 className="text-center text-3xl font-extrabold drop-shadow">{title}</h1>
              <p className="text-center opacity-90">{thanks ? T.thanks : T.subtitle}</p>
              {hintOpen && (
                <div className="draw-card w-full p-4 text-left">
                  <p className="font-bold">{T.installTitle}</p>
                  <p className="mt-1 text-sm opacity-90">{T.installBody}</p>
                  <button className="draw-btn ghost mt-3" style={{ padding: '6px 16px', fontSize: 14 }}
                    onClick={() => { local.set('draw_install_dismissed', '1'); setHintOpen(false); }}>{T.dismiss}</button>
                </div>
              )}
              {fsAvailable && !hintOpen && (
                <button className="draw-btn ghost" style={{ padding: '6px 18px', fontSize: 14 }}
                  onClick={() => {
                    const el: any = document.documentElement;
                    (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
                  }}>⛶ {T.fullscreen}</button>
              )}
              <input
                value={nickname} maxLength={40} placeholder={T.nicknameLabel}
                onChange={(e) => setNickname(e.target.value)}
                className="w-full rounded-2xl px-4 py-3 text-center text-lg text-slate-800 outline-none"
              />
              <p className="mt-1 text-lg font-bold">{T.pickCategory}</p>
              <div className="flex w-full flex-col gap-3 pb-6">
                {config.categories.map((c) => (
                  <button key={c.id} className="draw-cat" disabled={!c.available} onClick={() => chooseCategory(c)}>
                    <span className="block text-xl font-bold">{c.name}</span>
                    {(c.description || !c.available) && (
                      <span className="block text-sm opacity-85">{c.available ? c.description : T.categoryUnavailable}</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {phase === 'pick' && (
          <>
            <div className="absolute left-0 right-0 top-0 grid grid-cols-[1fr_auto_1fr] items-center gap-2 p-3 sm:p-4" style={{ pointerEvents: 'none' }}>
              <div className="draw-card max-w-full justify-self-start truncate px-3.5 py-2 text-sm sm:text-base font-bold" style={{ pointerEvents: 'auto' }}>{category?.name}</div>
              <div className="justify-self-center">{soundControls}</div>
              <button className="draw-btn ghost justify-self-end whitespace-nowrap" style={{ padding: '8px 16px', fontSize: 15, pointerEvents: 'auto' }}
                disabled={busy} onClick={() => backToCategories(false)}>{T.changeCategory}</button>
            </div>
            <p className="absolute left-0 right-0 top-16 text-center text-lg font-bold drop-shadow" style={{ pointerEvents: 'none' }}>{T.pickGift}</p>
            {testBadge && (
              <div className="absolute left-0 right-0 top-24 flex justify-center" style={{ pointerEvents: 'none' }}>
                {testBadge}
              </div>
            )}
            {!use3d && <Santa className="absolute bottom-0 left-2 w-28 draw-bob" />}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2" style={{ pointerEvents: 'none' }}>
              {brandLogo('scene')}
            </div>
          </>
        )}

        {(phase === 'ready' || phase === 'opening') && picked && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-8 px-5" style={{ pointerEvents: 'none' }}>
            <div ref={stageRef} className="relative"
              onPointerDown={phase === 'ready' ? tapGift : undefined}
              style={{
                width: 'min(62vw, 300px)',
                aspectRatio: '1 / 1',
                willChange: 'transform',
                cursor: phase === 'ready' ? 'pointer' : undefined,
                pointerEvents: phase === 'ready' ? 'auto' : 'none',
                touchAction: 'manipulation',
              }}>
              {!use3d && (
                <>
                  <div className={`absolute stage-glow ${phase === 'opening' || tapCount > 0 ? 'build' : 'calm'}`}
                    style={{ inset: '-40%', borderRadius: '50%', willChange: 'transform, opacity', pointerEvents: 'none' }} />
                  <img src={giftSrc} alt="" draggable={false}
                    className={`relative h-full w-full ${phase === 'opening' ? 'gift-shake' : 'gift-idle'}`}
                    style={{ willChange: 'transform' }} />
                </>
              )}
            </div>
            {notice && <p className="max-w-xs rounded-2xl bg-black/30 px-4 py-2 text-center text-sm font-semibold">{notice}</p>}
            <div
              aria-hidden={phase !== 'ready'}
              className={`flex flex-col items-center gap-5 transition-opacity duration-200 ${phase === 'ready' ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
              style={{ pointerEvents: 'none' }}
            >
              <button
                className="draw-btn gold big"
                style={{ pointerEvents: phase === 'ready' ? 'auto' : 'none' }}
                disabled={phase !== 'ready'}
                onClick={openGift}
              >
                {T.openGift}
              </button>
              <div className="flex flex-col items-center gap-2">
                <button
                  className="draw-btn ghost"
                  disabled={phase !== 'ready'}
                  style={{ padding: '8px 22px', fontSize: 16, pointerEvents: phase === 'ready' ? 'auto' : 'none' }}
                  onClick={cancelPick}
                >
                  {T.changeBox}
                </button>
                <p className="max-w-xs text-center text-xs opacity-80">{T.changeBoxHint}</p>
              </div>
            </div>
          </div>
        )}

        {phase === 'reveal' && result && (
          <>
            {special && <div className="prize-rays" />}
            {!use3d && (
              <div className="absolute inset-0 flex items-center justify-center" style={{ pointerEvents: 'none' }}>
                <div ref={stageRef} className="gift-pop" style={{ width: 'min(50vw, 240px)', aspectRatio: '1 / 1' }}>
                  <img src={giftSrc} alt="" draggable={false} className="h-full w-full" />
                </div>
              </div>
            )}
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-5" style={{ pointerEvents: 'none' }}>
              <div className={`prize-card card-in w-full max-w-lg text-center ${special ? 'special' : ''}`}>
                {special && <div className="-mt-9 mb-3 flex justify-center"><span className="prize-badge text-lg">★ {T.special} ★</span></div>}
                {isTest && (
                  <div className="mb-2 flex justify-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900">
                      <FlaskConical size={14} strokeWidth={2.5} aria-hidden="true" />
                      <span>{T.testModeResult}</span>
                    </span>
                  </div>
                )}
                <p className="mb-3 font-extrabold leading-tight"
                  style={{ fontSize: 'clamp(26px, 4vw, 36px)', color: '#d9480f', textShadow: '0 2px 0 rgba(255, 190, 90, 0.55)', textWrap: 'balance' } as React.CSSProperties}>{T.congrats}</p>
                {result.prize.imageUrl ? (
                  <img src={result.prize.imageUrl} alt="" draggable={false}
                    className="mx-auto mb-4 rounded-3xl bg-white object-contain shadow-lg"
                    // As large as the screen allows: the picture is the payoff, so it is sized
                    // by the shorter of width and height rather than a fixed small box.
                    style={{ width: 'min(78vw, 46vh, 420px)', height: 'min(78vw, 46vh, 420px)' }} />
                ) : (
                  <div className="mx-auto mb-3 flex items-center justify-center rounded-3xl bg-amber-50"
                    style={{ width: 'min(60vw, 30vh, 240px)', height: 'min(60vw, 30vh, 240px)' }}>
                    <Gift size={96} strokeWidth={1.6} className="text-amber-500" aria-hidden="true" />
                  </div>
                )}
                <p className="text-3xl font-extrabold leading-tight">{result.prize.name}</p>
                {result.prize.description && <p className="mt-1 text-base text-slate-600">{result.prize.description}</p>}
              </div>
              <div className="relative flex w-full items-center justify-center">
                {!revealActionsReady && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
                    <div
                      className="h-3.5 w-56 sm:w-64 overflow-hidden rounded-full border border-white/50 p-0.5 backdrop-blur-sm"
                      style={{ background: 'rgba(15, 23, 66, 0.55)', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.35)' }}
                    >
                      <div
                        className="countdown-fill h-full w-full rounded-full"
                        style={{
                          background: 'linear-gradient(90deg, #ffe27a, #ffb703, #ff8800)',
                          boxShadow: '0 0 10px rgba(255, 210, 90, 0.75)',
                        }}
                      />
                    </div>
                  </div>
                )}
                <div className="card-in-late flex flex-wrap items-center justify-center gap-3"
                  style={{ pointerEvents: revealActionsReady ? 'auto' : 'none' }}>
                  <button className="draw-btn gold" disabled={busy || !revealActionsReady} onClick={nextRound}>{T.again}</button>
                  <button className="draw-btn ghost" disabled={busy || !revealActionsReady} onClick={() => backToCategories(false)}>{T.changeCategory}</button>
                  <button className="draw-btn ghost" disabled={busy || !revealActionsReady} onClick={() => backToCategories(true)}>{T.finish}</button>
                </div>
              </div>
            </div>
            <div className={`flash ${special ? 'flash-special' : 'flash-soft'}`} />
          </>
        )}

        {phase === 'exhausted' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-6 pt-14 text-center">
            {testBadge}
            {brandLogo('hero')}
            {!use3d && <Santa className="w-36 draw-bob" />}
            <p className="text-xl font-bold drop-shadow">{T.allClaimed}</p>
            <div className="flex flex-wrap justify-center gap-3">
              <button className="draw-btn gold" disabled={busy} onClick={() => backToCategories(false)}>{T.changeCategory}</button>
              <button className="draw-btn ghost" disabled={busy} onClick={() => backToCategories(true)}>{T.finish}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default PrizeDrawPlay;
