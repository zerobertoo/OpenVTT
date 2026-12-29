import { AREA_EFFECTS, DEFAULT_LIGHT_FEATHER, floorOf, type TokenDto, TRAVELLING_EFFECTS, type UserDto } from "@openvtt/shared";
import { useQueryClient } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import { api } from "./api";
import { RoomEntry } from "./components/screens/RoomEntry";
import { TableLoading } from "./components/screens/TableLoading";
import { DiceOverlay } from "./components/table/DiceOverlay";
import { DiceTray } from "./components/table/DiceTray";
import { Drawer } from "./components/table/Drawer";
import { DrawOptions } from "./components/table/DrawOptions";
import { EffectOptions } from "./components/table/EffectOptions";
import { EnvironmentOverlay } from "./components/table/EnvironmentOverlay";
import { FloorSwitcher } from "./components/table/FloorSwitcher";
import { LightOptions } from "./components/table/LightOptions";
import { MapLayersMenu } from "./components/table/MapLayersMenu";
import { MapToolbar } from "./components/table/MapToolbar";
import { OnlineChip } from "./components/table/OnlineChip";
import { RulerOptions } from "./components/table/RulerOptions";
import { SelectionBar } from "./components/table/SelectionBar";
import { EmptyMap } from "./components/table/TableGuide";
import { TableKeyboard } from "./components/table/TableKeyboard";
import { TableSounds } from "./components/table/TableSounds";
import { TableTour } from "./components/table/TableTour";
import { TitleChip } from "./components/table/TitleChip";
import { Compendium } from "./components/tokens/Compendium";
import { Button } from "./components/ui/button";
import { ConfirmDialog } from "./components/ui/dialog";
import { TipProvider } from "./components/ui/tooltip";
import { toastActionFailure } from "./lib/actionFailure";
import { AMOUNT_EFFECTS, effectHits, tokenCenter } from "./lib/effectActions";
import { EFFECT_IMPACT_MS, tokenAt } from "./lib/mapEffects";
import { OnlineContext } from "./lib/online";
import { usePreferences } from "./lib/preferences";
import { type LightInput, undoableActions, withoutId } from "./lib/tableActions";
import { useUndo } from "./lib/undo";
import { MapView } from "./MapView";
import { ChatPanel } from "./panels/ChatPanel";
import { JournalPanel } from "./panels/JournalPanel";
import { ScenePanel } from "./panels/ScenePanel";
import { SettingsPanel } from "./panels/SettingsPanel";
import { SheetsPanel } from "./panels/SheetsPanel";
import { TokenPanel } from "./panels/TokenPanel";
import { queryKeys } from "./queries";
import { PLAYER_LAYERS, type TableTab, useTableUi } from "./tableStore";
import { useAction } from "./ui";
import { useCan } from "./useCan";
import { useFormat } from "./useFormat";
import { useWorldState } from "./useWorldState";

/** A light as placed with the light tool; the game master edits it afterwards. */
const NEW_LIGHT: LightInput = { x: 0, y: 0, radius: 4, intensity: 1, color: "#ffffff", shadows: true, feather: DEFAULT_LIGHT_FEATHER };

/** How often a table that cannot connect re-checks the session and the list of worlds. */
const REVALIDATE_WHILE_OFFLINE_MS = 8000;

interface Props {
  worldId: string;
  user: UserDto;
}

export function Table({ worldId, user }: Props) {
  const { t, i18n } = useTranslation();
  const { state, connected, send } = useWorldState(worldId);
  const {
    tab,
    drawerOpen,
    tool,
    selectedTokenId,
    selectedTokenIds,
    gmViewSceneId,
    gmViewFloorId,
    layers,
    viewAsUserId,
    diceTrayOpen,
    draw,
    view,
  } = useTableUi(
    // Only these fields: pings and effects also live in the store and must not re-render the table.
    useShallow((ui) => ({
      tab: ui.tab,
      drawerOpen: ui.drawerOpen,
      tool: ui.tool,
      selectedTokenId: ui.selectedTokenId,
      selectedTokenIds: ui.selectedTokenIds,
      gmViewSceneId: ui.gmViewSceneId,
      gmViewFloorId: ui.gmViewFloorId,
      layers: ui.layers,
      viewAsUserId: ui.viewAsUserId,
      diceTrayOpen: ui.diceTrayOpen,
      draw: ui.draw,
      view: ui.view,
    })),
  );
  const {
    setTab,
    toggleDrawer,
    setTool,
    selectToken,
    toggleToken,
    selectTokens,
    viewScene,
    viewFloor,
    reset,
    setDiceTrayOpen,
    setLayer,
    setViewAs,
    setView,
  } = useTableUi.getState();

  // Each world starts with a clean UI: no selected token, chat tab, panels open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the extra dependencies are what re-runs the effect
  useEffect(() => reset, [worldId, reset]);
  const [helpOpen, setHelpOpen] = useState(false);
  const rulerShape = usePreferences((p) => p.rulerShape);
  const diagonalRule = usePreferences((p) => p.diagonalRule);
  const drawerWidth = usePreferences((p) => p.drawerWidth);
  // A shared screen opens the table with `?tv` and shows only the map, without what is meant for the game master alone.
  useEffect(() => {
    if (new URLSearchParams(location.search).has("tv")) setView("tv");
  }, [setView]);
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  // Position in the floor's light list of the light being edited with the light tool.
  const [selectedLight, setSelectedLight] = useState<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selection only has to reset when the tool or the viewed floor changes
  useEffect(() => setSelectedLight(null), [tool, gmViewSceneId, gmViewFloorId]);
  // A projectile started on one scene or floor is not finished on another.
  const activeSceneId = state?.activeSceneId;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the scene or floor on screen changes
  useEffect(() => useTableUi.getState().setEffectOrigin(null), [gmViewSceneId, gmViewFloorId, activeSceneId]);

  // A connection that stays down may mean the person lost access (removed, world deleted, session ended),
  // not only a bad network. Re-checking makes the router show the right screen instead of retrying forever.
  const queryClient = useQueryClient();
  useEffect(() => {
    if (connected) return;
    const timer = setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
      void queryClient.invalidateQueries({ queryKey: queryKeys.worlds });
    }, REVALIDATE_WHILE_OFFLINE_MS);
    return () => clearInterval(timer);
  }, [connected, queryClient]);

  const can = useCan(state?.yourRole, user.id);
  const canControl = can.canControlToken;
  const format = useFormat();
  // The tray only picks the dice and how they are thrown; the server rolls them like any other /r message.
  const { run: runRoll, error: rollError } = useAction();
  const rollFromTray = useCallback(
    async (notation: string, gmOnly: boolean) =>
      Boolean(await runRoll(() => api.sendMessage(worldId, { content: `/r ${notation}`, toUserId: null, gmOnly }))),
    [runRoll, worldId],
  );
  const move = useCallback((tokenId: string, x: number, y: number) => send({ type: "token.move", tokenId, x, y }), [send]);
  const isGmRole = can.isGm;
  const actions = useMemo(
    () => undoableActions(worldId, move, isGmRole ? useUndo.getState().record : () => () => undefined),
    [worldId, move, isGmRole],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: the extra dependencies are what re-runs the effect
  useEffect(() => useUndo.getState().clear, [worldId]);
  // An effect acts on the tokens as they are when it lands, not as they were when it was fired.
  const latestFloorTokens = useRef<TokenDto[]>([]);

  // The preview only makes sense for a player who is still in the world.
  const previewedPlayer = can.isGm ? state?.members.find((m) => m.role === "player" && m.userId === viewAsUserId) : undefined;
  const viewAs = previewedPlayer?.userId ?? null;
  // The server forgets the preview when the socket drops, so it is asked for again on every (re)connect.
  useEffect(() => {
    if (connected && viewAs) send({ type: "world.viewAs", userId: viewAs });
  }, [connected, viewAs, send]);
  const changeViewAs = (userId: string | null) => {
    setViewAs(userId);
    // Asking for a preview happens in the effect above; going back is the only message to send here.
    if (!userId) send({ type: "world.viewAs", userId: null });
  };

  if (!state) return <TableLoading connecting={!connected} />;

  const isGm = can.isGm;
  // Players always follow the active scene; the GM can look at any scene.
  const viewSceneId = isGm
    ? gmViewSceneId && state.scenes.some((s) => s.id === gmViewSceneId)
      ? gmViewSceneId
      : state.activeSceneId
    : state.activeSceneId;
  const scene = state.scenes.find((s) => s.id === viewSceneId) ?? null;
  // Players see the floor the server picked for them (the only one sent); the game master picks any floor, or follows the
  // player they are previewing.
  const floor = scene
    ? floorOf(scene, isGm ? (viewAs ? state.viewFloorId : (gmViewFloorId ?? scene.tableFloorId)) : state.viewFloorId)
    : null;
  // The game master can see the floor below faintly through the current one (never while previewing a player).
  const ghostFloor =
    isGm && !viewAs && layers.floorBelow && scene && floor
      ? (scene.floors[scene.floors.findIndex((f) => f.id === floor.id) - 1] ?? null)
      : null;
  const floorLights = floor?.lights.map(withoutId) ?? [];
  const saveLights = (next: LightInput[]) => floor && actions.changeLights(floor, next);
  const floorTokens = state.tokens.filter((tk) => tk.floorId === floor?.id);
  latestFloorTokens.current = floorTokens;
  const selectedToken = state.tokens.find((tk) => tk.id === selectedTokenId) ?? null;
  // Tokens that vanished (deleted, out of sight) silently leave the selection.
  const selectedTokens = state.tokens.filter((tk) => selectedTokenIds.includes(tk.id));
  const movableTokens = selectedTokens.filter(canControl);
  const rotateSelection = (degrees: number) => {
    if (movableTokens.length) actions.rotate(movableTokens, degrees);
  };
  const removeSelection = () => {
    if (isGm && selectedTokens.length > 0) setConfirmingRemoval(true);
  };

  // The drop point becomes the middle of a one-cell token, snapped to a square grid.
  const placeEntry = (entryId: string, x: number, y: number) => {
    if (!scene || !floor) return;
    const half = scene.gridSize / 2;
    const snap = (v: number) => (scene.gridType === "square" ? Math.round((v - half) / scene.gridSize) * scene.gridSize : v - half);
    actions.place(entryId, scene.id, floor.id, snap(x), snap(y), i18n.language);
  };

  /** PageUp and PageDown: look at the floor above or below, staying inside the stack. */
  const changeFloorBy = (direction: 1 | -1) => {
    if (!scene || !floor) return;
    const next = scene.floors[scene.floors.findIndex((f) => f.id === floor.id) + direction];
    if (next) viewFloor(next.id);
  };

  const tabs: TableTab[] = isGm
    ? ["chat", "tokens", "sheets", "journal", "scenes", "world"]
    : ["chat", "tokens", "sheets", "journal", "world"];

  const stageStyle = {
    "--drawer-space": drawerOpen && view === "normal" ? "calc(var(--drawer-width) + 1.8rem)" : "0px",
    ...(drawerWidth ? { "--drawer-width": `${drawerWidth}px` } : {}),
  } as CSSProperties;

  const renderPanel = (id: TableTab) => {
    switch (id) {
      case "chat":
        return <ChatPanel state={state} userId={user.id} />;
      case "tokens":
        return (
          <>
            <TokenPanel
              state={state}
              userId={user.id}
              viewSceneId={viewSceneId}
              viewFloorId={floor?.id ?? null}
              token={selectedToken}
              actions={actions}
            />
            {isGm && (
              <Compendium
                worldId={state.id}
                actors={state.actors}
                actions={actions}
                onPlace={(entryId) => {
                  if (!scene) return;
                  const center = useTableUi.getState().mapCenter() ?? { x: scene.width / 2, y: scene.height / 2 };
                  placeEntry(entryId, center.x, center.y);
                }}
              />
            )}
          </>
        );
      case "sheets":
        return <SheetsPanel state={state} locale={i18n.language} actions={actions} />;
      case "journal":
        return <JournalPanel state={state} isGm={isGm} actions={actions} />;
      case "scenes":
        return (
          <ScenePanel
            state={state}
            viewSceneId={viewSceneId}
            onView={viewScene}
            onChangeScene={actions.changeScene}
            onRenameFloor={actions.renameFloor}
            onAddFloor={actions.addFloor}
          />
        );
      case "world":
        return <SettingsPanel state={state} />;
    }
  };

  // A disabled fieldset turns off every control inside it, so nothing can be sent into a dead connection.
  const renderPanelWhenOnline = (id: TableTab) => (
    <OnlineContext.Provider value={connected}>
      <fieldset disabled={!connected} className="contents">
        {renderPanel(id)}
      </fieldset>
    </OnlineContext.Provider>
  );

  return (
    <MotionConfig reducedMotion="user">
      <TipProvider>
        <main
          className={view === "tv" ? "table-stage tv-view" : "table-stage"}
          style={stageStyle}
          data-drawer={drawerOpen ? "open" : "closed"}
        >
          {scene ? (
            <MapView
              scene={scene}
              floor={floor}
              ghostFloor={ghostFloor}
              // The shared screen never shows hidden tokens or health bars: the game master receives health for every token.
              tokens={view === "tv" ? floorTokens.filter((tk) => !tk.hidden).map((tk) => ({ ...tk, hp: null, hpMax: null })) : floorTokens}
              tool={tool}
              selectedTokenIds={selectedTokenIds}
              canControl={canControl}
              onSelect={selectToken}
              onToggle={toggleToken}
              onSelectMany={selectTokens}
              onMove={move}
              vision={state.vision}
              layers={viewAs || view === "tv" ? PLAYER_LAYERS : layers}
              onToggleDoor={(wallId, open) => void api.setDoorOpen(scene.id, wallId, open).catch(toastActionFailure)}
              onPing={(x, y, focus) => send({ type: "map.ping", x, y, focus: isGm && focus, floorId: isGm ? floor?.id : undefined })}
              onEffectPoint={(x, y) => {
                if (!isGm || viewAs) return;
                const ui = useTableUi.getState();
                const { effectKind: kind, effectValue: value, effectOrigin: origin } = ui;
                const area = AREA_EFFECTS.includes(kind);
                // Anything aimed at one spot centres on the token standing there.
                const aimed = area ? undefined : tokenAt(floorTokens, scene.gridSize, x, y);
                const at = aimed ? tokenCenter(aimed, scene.gridSize) : { x, y };
                const base = { type: "map.effect", kind, floorId: floor?.id } as const;
                // Anything that travels takes two clicks: where it starts, then where it lands.
                if (TRAVELLING_EFFECTS.includes(kind)) {
                  if (!origin) return ui.setEffectOrigin(at);
                  ui.setEffectOrigin(null);
                  send({ ...base, x: origin.x, y: origin.y, toX: at.x, toY: at.y, value });
                } else send({ ...base, ...at, value });
                if (!ui.effectAffects) return;
                // The effect also acts on the tokens it lands on, at the moment it lands, so two effects in a row
                // add up instead of the second one overwriting the first. Each change can be undone.
                const amount = AMOUNT_EFFECTS.includes(kind) ? value : ui.effectDamage;
                setTimeout(() => {
                  const hits = effectHits(kind, at, value, amount, latestFloorTokens.current, scene);
                  for (const hit of hits)
                    if (Object.keys(hit.changes).length) void actions.changeToken(hit.token, hit.changes).catch(toastActionFailure);
                  const pushed = hits.flatMap(({ token, moveTo }) => (moveTo ? [{ token, ...moveTo }] : []));
                  if (pushed.length) actions.moveTokens(pushed);
                }, EFFECT_IMPACT_MS[kind]);
              }}
              formatDistance={(cells) => format.distance(cells, scene)}
              rulerShape={rulerShape}
              diagonalRule={diagonalRule}
              draw={draw}
              onDraw={(drawing) => floor && actions.draw(scene.id, floor.id, drawing)}
              onErase={(drawingId) => {
                const drawing = floor?.drawings.find((d) => d.id === drawingId);
                if (drawing && floor) actions.erase(scene.id, floor.id, drawing);
              }}
              onMoved={actions.moved}
              onDropEntry={(entryId, x, y) => isGm && placeEntry(entryId, x, y)}
              canErase={(drawing) => isGm || drawing.authorId === user.id}
              selectedLight={selectedLight}
              onSelectLight={setSelectedLight}
              onAddLight={(x, y) => {
                if (!isGm || viewAs) return;
                const next = [...floorLights, { ...NEW_LIGHT, x: Math.round(x), y: Math.round(y) }];
                saveLights(next);
                setSelectedLight(next.length - 1);
              }}
              onMoveLight={(index, x, y) =>
                isGm && !viewAs && saveLights(floorLights.map((l, i) => (i === index ? { ...l, x: Math.round(x), y: Math.round(y) } : l)))
              }
            />
          ) : (
            <EmptyMap isGm={isGm} />
          )}

          {scene && <EnvironmentOverlay environment={state.environment} />}

          {/* Secret rolls and whispers must not animate or chime on the shared screen. */}
          {view !== "tv" && <DiceOverlay messages={state.messages} userId={user.id} />}
          {view !== "tv" && <TableSounds state={state} userId={user.id} />}
          {view !== "tv" && <RoomEntry state={state} userId={user.id} fallbackName={user.username} />}
          {scene && view === "normal" && <TableTour isGm={isGm} />}
          <TableKeyboard
            scene={scene}
            movableTokens={movableTokens}
            onMove={actions.moveTokens}
            onRotate={rotateSelection}
            onRemove={removeSelection}
            onUndo={isGm ? useUndo.getState().undo : undefined}
            onRedo={isGm ? useUndo.getState().redo : undefined}
            onChangeFloor={isGm && scene && scene.floors.length > 1 && !viewAs ? changeFloorBy : undefined}
            helpOpen={helpOpen}
            onHelpOpenChange={setHelpOpen}
          />
          {view === "normal" ? (
            <>
              <TitleChip worldName={state.name} connected={connected} isGm={isGm} onShowShortcuts={() => setHelpOpen(true)} />
              {tool === "ruler" && <RulerOptions scene={scene} />}
              {tool === "effect" && isGm && !viewAs && <EffectOptions />}
              {tool === "draw" && scene && (
                <DrawOptions
                  isGm={isGm}
                  lockedLayers={scene.lockedLayers}
                  onClear={() => floor && void api.clearDrawings(scene.id, floor.id).catch(toastActionFailure)}
                />
              )}
              {tool === "light" && isGm && !viewAs && (
                <LightOptions
                  light={selectedLight === null ? null : (floorLights[selectedLight] ?? null)}
                  onChange={(changes) => saveLights(floorLights.map((l, i) => (i === selectedLight ? { ...l, ...changes } : l)))}
                  onDelete={() => {
                    saveLights(floorLights.filter((_, i) => i !== selectedLight));
                    setSelectedLight(null);
                  }}
                />
              )}
              {selectedTokens.length > 1 && (
                <SelectionBar
                  count={selectedTokens.length}
                  canRotate={movableTokens.length > 0}
                  canDelete={isGm}
                  onRotate={rotateSelection}
                  onDelete={removeSelection}
                  onClear={() => selectToken(null)}
                />
              )}
              <ConfirmDialog
                open={confirmingRemoval}
                onOpenChange={setConfirmingRemoval}
                title={t("selection.deleteTitle", { count: selectedTokens.length })}
                description={t("selection.deleteBody")}
                confirmLabel={t("common.delete")}
                cancelLabel={t("common.cancel")}
                tone="danger"
                onConfirm={() => {
                  setConfirmingRemoval(false);
                  actions.remove(selectedTokens);
                  selectToken(null);
                }}
              />
              {isGm && scene && floor && scene.floors.length > 1 && (
                <FloorSwitcher
                  floors={scene.floors}
                  currentId={floor.id}
                  tableFloorId={scene.tableFloorId}
                  onChange={viewFloor}
                  disabled={viewAs !== null}
                />
              )}
              <MapToolbar
                tool={tool}
                onToolChange={setTool}
                canDraw={!can.isObserver}
                canLight={isGm && !viewAs}
                diceTrayOpen={diceTrayOpen}
                onToggleDiceTray={() => setDiceTrayOpen(!diceTrayOpen)}
                layersMenu={
                  isGm && (
                    <MapLayersMenu
                      scene={scene}
                      players={state.members.filter((m) => m.role === "player")}
                      layers={layers}
                      onLayerChange={setLayer}
                      viewAsUserId={viewAs}
                      onViewAsChange={changeViewAs}
                      onLockChange={(lockedLayers) => scene && void actions.changeScene(scene, { lockedLayers }).catch(toastActionFailure)}
                    />
                  )
                }
              />
              {diceTrayOpen && <DiceTray onRoll={rollFromTray} error={rollError} onClose={() => setDiceTrayOpen(false)} />}
              <p className="map-hint">{t("map.hint")}</p>
              <OnlineChip members={state.members} />
              <Drawer
                open={drawerOpen}
                onToggle={toggleDrawer}
                tab={tab}
                onTabChange={setTab}
                tabs={tabs}
                renderPanel={renderPanelWhenOnline}
              />
            </>
          ) : (
            view === "focus" && (
              <Button variant="secondary" size="sm" className="focus-exit" onClick={() => setView("normal")}>
                {t("table.exitFocus")}
              </Button>
            )
          )}
        </main>
      </TipProvider>
    </MotionConfig>
  );
}
