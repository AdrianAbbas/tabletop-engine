import { useEffect, useRef, useState } from 'react';
import type { CampaignInfo } from '../shared/api';
import { errorText } from './hooks';

export function useCampaignInfo(): CampaignInfo | null {
  const [info, setInfo] = useState<CampaignInfo | null>(null);
  useEffect(() => {
    const off = window.tabletop.campaign.onInfo(setInfo);
    void window.tabletop.campaign.getInfo().then(setInfo);
    return off;
  }, []);
  return info;
}

type Popup = null | 'new' | 'open';

/**
 * Top bar (roadmap 1.6): the open campaign's name, New / Open (recent list),
 * Export / Import as .zip, and banners for recovered work, repaired files and
 * autosave errors. Repaints only when something changes (no timers).
 */
export function CampaignBar({ info }: { info: CampaignInfo | null }) {
  const [popup, setPopup] = useState<Popup>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const api = window.tabletop.campaign;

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

  return (
    <div className="campaign-bar" data-testid="campaign-bar">
      <div className="campaign-row">
        <span className="campaign-name" data-testid="campaign-name" title={info?.open?.dir ?? ''}>
          {info?.open?.name ?? 'No campaign open'}
        </span>
        <button
          type="button"
          disabled={busy}
          aria-expanded={popup === 'new'}
          onClick={() => setPopup(popup === 'new' ? null : 'new')}
        >
          New campaign…
        </button>
        <button
          type="button"
          disabled={busy}
          aria-expanded={popup === 'open'}
          onClick={() => setPopup(popup === 'open' ? null : 'open')}
        >
          Open campaign…
        </button>
        <button
          type="button"
          disabled={busy || !info?.open}
          onClick={() =>
            run(async () => {
              const r = await api.exportZip();
              if (r) setNotice(exportNotice('Campaign', r.file, r.missingAssets));
            })
          }
        >
          Export campaign…
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const r = await api.importZip();
              if (r) setPopup(null);
            })
          }
        >
          Import campaign…
        </button>
        {info && !info.save.ok && (
          <span className="badge badge-danger" data-testid="save-status">
            Not saved
          </span>
        )}
      </div>

      {popup === 'new' && info && (
        <NewCampaignForm
          info={info}
          busy={busy}
          onCancel={() => setPopup(null)}
          onCreate={(name, parent) =>
            run(async () => {
              await api.create(name, parent);
              setPopup(null);
            })
          }
        />
      )}
      {popup === 'open' && info && (
        <div className="campaign-popup" role="dialog" aria-label="Open campaign">
          {info.recent.length > 0 ? (
            <ul className="recent-list" aria-label="Recent campaigns" data-testid="recent-list">
              {info.recent.map((r) => (
                <li key={r.dir}>
                  <button
                    type="button"
                    disabled={busy || r.dir === info.open?.dir}
                    title={r.dir}
                    onClick={() =>
                      run(async () => {
                        await api.open(r.dir);
                        setPopup(null);
                      })
                    }
                  >
                    {r.name}
                  </button>
                  <span className="hint recent-dir">{r.dir}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">No recent campaigns.</p>
          )}
          <div className="button-row">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const before = info.open?.dir;
                  const r = await api.open(null);
                  if (r.open?.dir !== before) setPopup(null);
                })
              }
            >
              Browse for a campaign folder…
            </button>
            <button type="button" onClick={() => setPopup(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {info && info.recovered > 0 && (
        <div className="warning" role="status" data-testid="recovery-banner">
          <p>
            The app closed without saving last time. {info.recovered} unsaved{' '}
            {info.recovered === 1 ? 'change was' : 'changes were'} recovered.
          </p>
          <button type="button" onClick={() => void api.dismissRecovery()}>
            OK
          </button>
        </div>
      )}
      {info && info.recovered === 0 && info.warnings.length > 0 && (
        <div className="warning" role="status" data-testid="campaign-warnings">
          {info.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
          <button type="button" onClick={() => void api.dismissRecovery()}>
            OK
          </button>
        </div>
      )}
      {info && !info.save.ok && (
        <p className="error" role="alert" data-testid="save-error">
          Autosave failed: {info.save.error}. Your changes are kept in memory; free up disk space or
          check the campaign folder, then keep working and it will try again.
        </p>
      )}
      {notice && (
        <p className="status" role="status" data-testid="campaign-notice">
          {notice}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function exportNotice(what: string, file: string, missing: string[]): string {
  const m = missing.length > 0 ? ` ${missing.length} map file(s) were missing and left out.` : '';
  return `${what} saved to ${file}.${m}`;
}

function NewCampaignForm({
  info,
  busy,
  onCancel,
  onCreate,
}: {
  info: CampaignInfo;
  busy: boolean;
  onCancel(): void;
  onCreate(name: string, parent: string | null): void;
}) {
  const [name, setName] = useState('New campaign');
  const [parent, setParent] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  const valid = name.trim().length > 0;
  return (
    <form
      className="campaign-popup"
      aria-label="New campaign"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onCreate(name.trim(), parent);
      }}
    >
      <label className="field">
        <span>Campaign name</span>
        <input
          ref={input}
          type="text"
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <p className="hint file-path" data-testid="new-campaign-location">
        Saved in: {parent ?? info.campaignsRoot}
      </p>
      <div className="button-row">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void window.tabletop.campaign.chooseParentFolder().then((p) => p && setParent(p))
          }
        >
          Change folder…
        </button>
        <button type="submit" className="primary" disabled={busy || !valid}>
          Create campaign
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
