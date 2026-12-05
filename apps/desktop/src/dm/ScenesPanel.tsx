import { useState } from 'react';
import { createScene, type Command } from '@tabletop/core';
import type { EngineSnapshot, SceneSummary } from '../shared/api';
import { exportNotice } from './CampaignBar';
import { errorText } from './hooks';

type Confirm =
  | null
  | { kind: 'scene'; id: string; name: string }
  | { kind: 'folder'; id: string; name: string; scenes: number };

/** Next free "Scene N" / "X (copy)" style name. */
function uniqueName(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** "Scene N", counting on from the number of scenes. */
function nextSceneName(count: number, taken: Set<string>): string {
  for (let i = count + 1; ; i++) if (!taken.has(`Scene ${i}`)) return `Scene ${i}`;
}

/**
 * The campaign's scenes (roadmap 1.6): switch the scene being edited, create,
 * rename, duplicate, delete (with confirmation), folders, and scene .zip
 * export/import. Switching never changes what the players see: that waits
 * for Publish.
 */
export function ScenesPanel({ snapshot }: { snapshot: EngineSnapshot }) {
  const engine = window.tabletop.engine;
  const { campaign } = snapshot.state;
  const library = snapshot.library;
  const activeId = campaign.activeSceneId;
  const active = library.find((s) => s.id === activeId) ?? null;
  const [renaming, setRenaming] = useState<{ kind: 'scene' | 'folder'; id: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const exec = (c: Command) => run(() => engine.execute(c));
  const names = new Set(library.map((s) => s.name));

  const newScene = () => {
    const scene = {
      ...createScene({ id: crypto.randomUUID(), name: nextSceneName(library.length, names) }),
      folderId: active?.folderId ?? null,
    };
    const index = active ? campaign.sceneIds.indexOf(active.id) + 1 : undefined;
    return exec({
      type: 'batch',
      label: 'New scene',
      commands: [
        { type: 'scene.create', scene, ...(index !== undefined ? { index } : {}) },
        { type: 'scene.setActive', sceneId: scene.id },
      ],
    });
  };
  const newFolder = () => {
    const folderNames = new Set(campaign.folders.map((f) => f.name));
    const folder = { id: crypto.randomUUID(), name: uniqueName('Folder', folderNames) };
    return run(async () => {
      await engine.execute({ type: 'folder.create', folder });
      setRenaming({ kind: 'folder', id: folder.id });
    });
  };
  const duplicate = (s: SceneSummary) => {
    const newId = crypto.randomUUID();
    return exec({
      type: 'batch',
      label: 'Duplicate scene',
      commands: [
        {
          type: 'scene.duplicate',
          sceneId: s.id,
          newId,
          name: uniqueName(`${s.name} (copy)`, names),
        },
        { type: 'scene.setActive', sceneId: newId },
      ],
    });
  };
  const deleteScene = (id: string) => {
    const i = library.findIndex((s) => s.id === id);
    const next = library[i + 1] ?? library[i - 1] ?? null;
    const commands: Command[] = [{ type: 'scene.delete', sceneId: id }];
    if (id === activeId && next) commands.push({ type: 'scene.setActive', sceneId: next.id });
    return exec({ type: 'batch', label: 'Delete scene', commands });
  };
  const deleteFolder = (id: string) =>
    exec({
      type: 'batch',
      label: 'Delete folder',
      commands: [
        ...library
          .filter((s) => s.folderId === id)
          .map((s): Command => ({ type: 'scene.setFolder', sceneId: s.id, folderId: null })),
        { type: 'folder.delete', folderId: id },
      ],
    });

  const sceneRow = (s: SceneSummary) => (
    <li key={s.id} className={s.id === activeId ? 'scene-row active' : 'scene-row'}>
      {renaming?.kind === 'scene' && renaming.id === s.id ? (
        <RenameBox
          label={`Rename scene ${s.name}`}
          value={s.name}
          onDone={(name) => {
            setRenaming(null);
            if (name && name !== s.name)
              void exec({ type: 'scene.update', sceneId: s.id, patch: { name } });
          }}
        />
      ) : (
        <button
          type="button"
          className="scene-button"
          aria-current={s.id === activeId ? 'true' : undefined}
          disabled={busy}
          onClick={() => s.id !== activeId && exec({ type: 'scene.setActive', sceneId: s.id })}
          onDoubleClick={() => setRenaming({ kind: 'scene', id: s.id })}
        >
          {s.name}
        </button>
      )}
      {s.id === snapshot.publishedSceneId && (
        <span className="badge" data-testid="on-table-badge" title="The players see this scene">
          on table
        </span>
      )}
    </li>
  );

  const loose = library.filter((s) => s.folderId === null);
  return (
    <section className="panel" aria-labelledby="scenes-heading" data-testid="scenes-panel">
      <h2 id="scenes-heading" className="panel-title">
        Scenes
      </h2>
      <div className="button-row">
        <button type="button" disabled={busy} onClick={newScene}>
          New scene
        </button>
        <button type="button" disabled={busy} onClick={newFolder}>
          New folder
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run(() => window.tabletop.campaign.importScene())}
        >
          Import scene…
        </button>
      </div>

      <ul className="scene-tree" data-testid="scene-list" aria-label="Scenes">
        {campaign.folders.map((f) => {
          const inside = library.filter((s) => s.folderId === f.id);
          return (
            <li key={f.id} className="folder" data-testid="scene-folder">
              <div className="folder-row">
                {renaming?.kind === 'folder' && renaming.id === f.id ? (
                  <RenameBox
                    label={`Rename folder ${f.name}`}
                    value={f.name}
                    onDone={(name) => {
                      setRenaming(null);
                      if (name && name !== f.name)
                        void exec({ type: 'folder.update', folderId: f.id, patch: { name } });
                    }}
                  />
                ) : (
                  <span className="folder-name">📁 {f.name}</span>
                )}
                <button
                  type="button"
                  className="small"
                  aria-label={`Rename folder ${f.name}`}
                  disabled={busy}
                  onClick={() => setRenaming({ kind: 'folder', id: f.id })}
                >
                  Rename
                </button>
                <button
                  type="button"
                  className="small"
                  aria-label={`Delete folder ${f.name}`}
                  disabled={busy}
                  onClick={() =>
                    setConfirm({ kind: 'folder', id: f.id, name: f.name, scenes: inside.length })
                  }
                >
                  Delete
                </button>
              </div>
              {inside.length > 0 ? (
                <ul>{inside.map(sceneRow)}</ul>
              ) : (
                <p className="hint folder-empty">Empty</p>
              )}
            </li>
          );
        })}
        {loose.map(sceneRow)}
      </ul>
      {library.length === 0 && <p className="hint">No scenes yet: add one with New scene.</p>}

      {active && (
        <div className="scene-actions" data-testid="scene-actions">
          <p className="hint">
            Editing <strong>{active.name}</strong>
            {active.id === snapshot.publishedSceneId
              ? ' (players see it).'
              : '. The players keep their scene until you Publish.'}
          </p>
          <div className="button-row">
            <button
              type="button"
              disabled={busy}
              onClick={() => setRenaming({ kind: 'scene', id: active.id })}
            >
              Rename scene
            </button>
            <button type="button" disabled={busy} onClick={() => duplicate(active)}>
              Duplicate scene
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const r = await window.tabletop.campaign.exportScene(active.id);
                  if (r) setNotice(exportNotice('Scene', r.file, r.missingAssets));
                })
              }
            >
              Export scene…
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirm({ kind: 'scene', id: active.id, name: active.name })}
            >
              Delete scene…
            </button>
          </div>
          {campaign.folders.length > 0 && (
            <label className="field">
              <span>Folder</span>
              <select
                value={active.folderId ?? ''}
                disabled={busy}
                onChange={(e) =>
                  exec({
                    type: 'scene.setFolder',
                    sceneId: active.id,
                    folderId: e.target.value === '' ? null : e.target.value,
                  })
                }
              >
                <option value="">(no folder)</option>
                {campaign.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {confirm && (
        <div className="confirm" role="alertdialog" aria-label="Confirm delete">
          <p>
            {confirm.kind === 'scene'
              ? `Delete the scene "${confirm.name}" and its maps, fog and notes?`
              : `Delete the folder "${confirm.name}"?${confirm.scenes > 0 ? ` Its ${confirm.scenes} scene(s) stay, outside any folder.` : ''}`}{' '}
            You can undo this with Ctrl+Z.
          </p>
          <div className="button-row">
            <button
              type="button"
              className="danger"
              onClick={() => {
                const c = confirm;
                setConfirm(null);
                void (c.kind === 'scene' ? deleteScene(c.id) : deleteFolder(c.id));
              }}
            >
              Delete
            </button>
            <button type="button" onClick={() => setConfirm(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {notice && (
        <p className="status" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function RenameBox({
  label,
  value,
  onDone,
}: {
  label: string;
  value: string;
  onDone(name: string | null): void;
}) {
  const [text, setText] = useState(value);
  return (
    <input
      type="text"
      aria-label={label}
      autoFocus
      maxLength={200}
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onDone(text.trim() || null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') {
          setText(value);
          onDone(null);
        }
      }}
    />
  );
}
