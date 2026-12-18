import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { LegacyRecovery } from '../components/LegacyRecovery';
import { EMPTY_REPORT_INFO, ValidationException } from '../data/store';
import { useSun } from '../data/SunContext';
import { DISPLAY, Rich, SolBtn, SolField, SolIcon } from '../components/Overlays';
import { useDirtyForm } from '../pwa/swUpdate';
import { initialsFrom } from '../ui/names';
import { circleBtn, eyebrow } from '../ui/sol';

const pageStyle: CSSProperties = {
  position: 'relative',
  minHeight: '100dvh',
  boxSizing: 'border-box',
  background: 'var(--bg)',
  color: 'var(--ink)',
  fontFamily: 'Manrope, system-ui, sans-serif',
  display: 'flex',
  flexDirection: 'column',
  maxWidth: 540,
  margin: '0 auto',
};

const bottomFooterStyle: CSSProperties = {
  position: 'sticky',
  bottom: 22,
  margin: 'auto 16px 0px',
  paddingTop: 24,
  paddingBottom: 22,
};

function DatosHeader({ title, onBack }: { title: string; onBack: () => void }) {
  const {
    state: { t },
  } = useSun();
  return (
    <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px 0px' }}>
      <button type="button" aria-label={t.t('nav.back')} onClick={onBack} style={circleBtn}>
        <SolIcon name="back" size={20} sw={2.2} />
      </button>
      <h1
        style={{
          margin: 0,
          ...DISPLAY,
          fontSize: 32,
          fontWeight: 800,
          letterSpacing: -1,
        }}
      >
        {title}
      </h1>
    </header>
  );
}

/** Ref 40 (`40-editar-perfil.html`): full profile editor for PDF headers. */
export function EditarPerfilScreen({
  onBack,
  onSaved = onBack,
}: {
  onBack: () => void;
  onSaved?: () => void | Promise<void>;
}) {
  const { store, state, auth } = useSun();
  const { t, profile, prefs } = state;

  const [initial] = useState(() => ({
    displayName: profile?.displayName ?? '',
    profession: prefs.profession,
    city: prefs.city,
    regProf: prefs.regProf,
    ci: prefs.ci,
    phone: prefs.phone,
  }));
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [profession, setProfession] = useState(initial.profession);
  const [city, setCity] = useState(initial.city);
  const [regProf, setRegProf] = useState(initial.regProf);
  const [ci, setCi] = useState(initial.ci);
  const [phone, setPhone] = useState(initial.phone);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const saveInFlight = useRef(false);

  useDirtyForm(
    displayName !== initial.displayName ||
      profession !== initial.profession ||
      city !== initial.city ||
      regProf !== initial.regProf ||
      ci !== initial.ci ||
      phone !== initial.phone,
  );

  const handleSave = async () => {
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    setSaving(true);
    setSaveError(false);
    try {
      await store.saveProfile({ displayName: displayName.trim() || null });
      await store.savePrefs({
        profession: profession.trim(),
        city: city.trim(),
        regProf: regProf.trim(),
        ci: ci.trim(),
        phone: phone.trim(),
      });
      await onSaved();
    } catch {
      setSaveError(true);
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <form
      style={pageStyle}
      onSubmit={(e) => {
        e.preventDefault();
        void handleSave();
      }}
    >
      <DatosHeader
        title={t.t('editPerfil.title')}
        onBack={() => {
          if (!saveInFlight.current) onBack();
        }}
      />

      <section style={{ padding: '16px 16px 0', display: 'flex', alignItems: 'center', gap: 14 }}>
        <span
          aria-hidden="true"
          style={{
            width: 64,
            height: 64,
            borderRadius: '50%',
            background: 'var(--sol)',
            color: 'var(--on-sol)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            ...DISPLAY,
            fontWeight: 800,
            fontSize: 24,
            flexShrink: 0,
          }}
        >
          {initialsFrom(displayName.trim() || profile?.displayName)}
        </span>
        <span style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.45, color: 'var(--muted)' }}>
          <Rich text={t.t('editPerfil.pdfHint')} />
        </span>
      </section>

      <section
        style={{ padding: '14px 16px 0', display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <SolField
          label={t.t('editPerfil.nameLabel')}
          value={displayName}
          onChange={setDisplayName}
          placeholder={t.t('perfil.defaultName')}
        />
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1.3, minWidth: 0 }}>
            <SolField
              label={t.t('editPerfil.profLabel')}
              value={profession}
              onChange={setProfession}
            />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <SolField label={t.t('perfil.cityLabel')} value={city} onChange={setCity} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <SolField
              label={t.t('editPerfil.regProfLabel')}
              value={regProf}
              onChange={setRegProf}
              prefix="N.º"
            />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <SolField label={t.t('editPerfil.ciLabel')} value={ci} onChange={setCi} />
          </div>
        </div>
        <SolField
          label={t.t('editPerfil.phoneLabel')}
          value={phone}
          onChange={setPhone}
          prefix="+595"
          inputMode="tel"
        />
        <SolField
          label={t.t('onb.email')}
          value={auth.user?.email || prefs.email || t.t('onb.emailPh')}
          onChange={() => {}}
          hint={t.t('editPerfil.emailHint')}
          suffix={<SolIcon name="lock" size={16} sw={2.2} />}
        />
      </section>

      <div style={bottomFooterStyle}>
        {saveError && <p role="alert">{t.t('onb.saveError')}</p>}
        <SolBtn type="submit" kind="ink" disabled={saving}>
          {t.t('editPerfil.save')}
        </SolBtn>
      </div>
    </form>
  );
}

/** Ref 41b (`41b-institucion-datos-informe.html`): institution PDF billing info. */
export function InstitucionInformeScreen({
  institutionId,
  onBack,
}: {
  institutionId?: string | null;
  onBack: () => void;
}) {
  const { store, state } = useSun();
  const { t, institutions, prefs } = state;

  const inst =
    (institutionId ? institutions.find((i) => i.id === institutionId) : institutions[0]) ?? null;
  const current = inst ? (prefs.institutionInfo[inst.id] ?? EMPTY_REPORT_INFO) : EMPTY_REPORT_INFO;

  const [initial] = useState(() => current);
  const [legalName, setLegalName] = useState(initial.legalName);
  const [sector, setSector] = useState(initial.sector);
  const [contactName, setContactName] = useState(initial.contactName);
  const [contactRole, setContactRole] = useState(initial.contactRole);
  const [contact, setContact] = useState(initial.contact);
  const [address, setAddress] = useState(initial.address);
  const [ruc, setRuc] = useState(initial.ruc);

  useDirtyForm(
    legalName !== initial.legalName ||
      sector !== initial.sector ||
      contactName !== initial.contactName ||
      contactRole !== initial.contactRole ||
      contact !== initial.contact ||
      address !== initial.address ||
      ruc !== initial.ruc,
  );

  const handleSave = async () => {
    if (!inst) {
      onBack();
      return;
    }
    await store.savePrefs({
      institutionInfo: {
        ...prefs.institutionInfo,
        [inst.id]: {
          legalName: legalName.trim(),
          sector: sector.trim(),
          contactName: contactName.trim(),
          contactRole: contactRole.trim(),
          contact: contact.trim(),
          address: address.trim(),
          ruc: ruc.trim(),
        },
      },
    });
    onBack();
  };

  return (
    <form
      style={pageStyle}
      onSubmit={(e) => {
        e.preventDefault();
        void handleSave();
      }}
    >
      <DatosHeader title={t.t('instInfo.title')} onBack={onBack} />
      <p
        style={{
          margin: '10px 20px 0',
          fontSize: 13.5,
          fontWeight: 600,
          lineHeight: 1.5,
          color: 'var(--ink-2)',
        }}
      >
        <Rich text={t.t('instInfo.lead', { inst: inst?.name ?? t.t('inst.namePlaceholder') })} />
      </p>

      <section
        style={{ padding: '14px 16px 0', display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <SolField label={t.t('instInfo.legalName')} value={legalName} onChange={setLegalName} />
        <SolField label={t.t('instInfo.sector')} value={sector} onChange={setSector} />
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1.2, minWidth: 0 }}>
            <SolField
              label={t.t('instInfo.contactName')}
              value={contactName}
              onChange={setContactName}
            />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <SolField
              label={t.t('instInfo.contactRole')}
              value={contactRole}
              onChange={setContactRole}
            />
          </div>
        </div>
        <SolField label={t.t('instInfo.contact')} value={contact} onChange={setContact} />
        <SolField label={t.t('instInfo.address')} value={address} onChange={setAddress} />
        <SolField
          label={t.t('instInfo.ruc')}
          value={ruc}
          onChange={setRuc}
          placeholder="80012345-6"
        />
      </section>

      <div style={bottomFooterStyle}>
        <SolBtn type="submit" kind="ink">
          {t.t('instInfo.save')}
        </SolBtn>
      </div>
    </form>
  );
}

interface ParsedPreview {
  fileName: string;
  rawText: string;
  institutions: number;
  guardias: number;
}

/** Ref 42 (`42-copia-de-seguridad.html`): JSON backup export & import with merge/replace mode. */
export function CopiaSeguridadScreen({ onBack }: { onBack: () => void }) {
  const { store, state } = useSun();
  const { t, today, institutions, guardias, cobros } = state;
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [previewFile, setPreviewFile] = useState<ParsedPreview | null>(null);
  const [replaceMode, setReplaceMode] = useState(false);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const fileName = `sun-copia-${today}.json`;

  const handleDownload = async () => {
    const json = await store.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handlePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as {
        version?: number;
        institutions?: unknown[];
        guardias?: unknown[];
      };
      if (
        parsed.version !== 1 ||
        !Array.isArray(parsed.institutions) ||
        !Array.isArray(parsed.guardias)
      ) {
        setPreviewFile(null);
        setFeedback({ kind: 'err', text: t.t('ajustes.importError') });
        return;
      }
      setPreviewFile({
        fileName: file.name,
        rawText,
        institutions: parsed.institutions.length,
        guardias: parsed.guardias.length,
      });
    } catch {
      setPreviewFile(null);
      setFeedback({ kind: 'err', text: t.t('ajustes.importError') });
    }
  };

  const handleImport = async () => {
    if (!previewFile) return;
    setFeedback(null);
    try {
      const imported = await store.importBackupJson(previewFile.rawText, { replace: replaceMode });
      setPreviewFile(null);
      setFeedback({
        kind: 'ok',
        text: t.t('ajustes.importSuccess', {
          insts: imported.institutions,
          guardias: imported.guardias,
          cobros: imported.cobros,
        }),
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text:
          err instanceof ValidationException
            ? t.t('ajustes.importError')
            : t.t('ajustes.importError'),
      });
    }
  };

  return (
    <div style={pageStyle}>
      <DatosHeader title={t.t('backup.title')} onBack={onBack} />
      <p
        style={{
          margin: '10px 20px 0',
          fontSize: 13.5,
          fontWeight: 600,
          lineHeight: 1.5,
          color: 'var(--ink-2)',
        }}
      >
        {t.t('backup.lead')}
      </p>

      <h2 style={{ ...eyebrow, margin: '18px 20px 8px' }}>{t.t('backup.exportHeading')}</h2>
      <div
        style={{
          margin: '0px 16px',
          borderRadius: 22,
          background: 'var(--cell)',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <span
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                background: 'var(--soft)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <SolIcon name="box" size={22} sw={2} />
            </span>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 15, fontWeight: 800 }}>{fileName}</span>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
                {t.t('backup.summary', {
                  insts: institutions.length,
                  guardias: guardias.length,
                  cobros: cobros.length,
                })}
              </span>
            </div>
          </div>
          <SolBtn kind="ink" h={50} icon="download" onClick={() => void handleDownload()}>
            {t.t('backup.download')}
          </SolBtn>
        </div>
      </div>

      <div style={{ margin: '16px 16px 0' }}>
        <SolBtn kind="outline" onClick={() => setLegacyOpen(true)}>
          {t.t('legacy.open')}
        </SolBtn>
      </div>
      {legacyOpen && <LegacyRecovery showEmpty onClose={() => setLegacyOpen(false)} />}

      <h2 style={{ ...eyebrow, margin: '16px 20px 8px' }}>{t.t('backup.importHeading')}</h2>
      <div
        style={{
          margin: '0px 16px',
          borderRadius: 22,
          background: 'var(--cell)',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            style={{
              height: 84,
              borderRadius: 18,
              border: '2px dashed var(--dashed)',
              background: 'transparent',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              color: 'var(--ink)',
              fontFamily: 'inherit',
            }}
          >
            <SolIcon name="upload" size={22} sw={2} />
            <span style={{ fontSize: 13.5, fontWeight: 800 }}>{t.t('backup.pickFile')}</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => void handlePick(e)}
          />

          {previewFile && (
            <div
              style={{
                padding: 12,
                borderRadius: 16,
                background: 'var(--ok-bg)',
                color: 'var(--ok-ink)',
                display: 'flex',
                gap: 10,
                alignItems: 'center',
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              <SolIcon name="check" size={18} sw={2.6} />
              <span style={{ flex: 1 }}>
                {`${previewFile.fileName} · ${previewFile.institutions} · ${previewFile.guardias}`}
              </span>
            </div>
          )}

          <div
            role="radiogroup"
            style={{ display: 'flex', padding: 4, borderRadius: 18, background: 'var(--soft)' }}
          >
            {[
              { id: false, label: t.t('backup.modeMerge') },
              { id: true, label: t.t('backup.modeReplace') },
            ].map((opt) => {
              const on = replaceMode === opt.id;
              return (
                <button
                  key={String(opt.id)}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setReplaceMode(opt.id)}
                  style={{
                    flex: 1,
                    height: 36,
                    borderRadius: 15,
                    border: 'none',
                    background: on ? 'var(--ink)' : 'transparent',
                    color: on ? 'var(--bg)' : 'var(--ink)',
                    font: '800 13px Manrope, sans-serif',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('backup.mergeHint')}
          </span>
        </div>
      </div>

      {feedback && (
        <span
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          style={{
            margin: '12px 16px 0',
            padding: '12px 14px',
            borderRadius: 18,
            background: feedback.kind === 'ok' ? 'var(--ok-bg)' : 'var(--bad-bg)',
            color: feedback.kind === 'ok' ? 'var(--ok-dark)' : 'var(--bad-dark)',
            fontSize: 12.5,
            fontWeight: 700,
          }}
        >
          {feedback.text}
        </span>
      )}

      {previewFile && (
        <div style={bottomFooterStyle}>
          <SolBtn kind="outline" h={56} icon="upload" onClick={() => void handleImport()}>
            {t.t('backup.importCta', { count: previewFile.guardias })}
          </SolBtn>
        </div>
      )}
    </div>
  );
}

function DeleteItemRow({
  icon,
  text,
  last = false,
}: {
  icon: ReactNode;
  text: string;
  last?: boolean;
}) {
  return (
    <div
      style={{
        minHeight: 48,
        padding: '10px 16px',
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        borderBottom: last ? 'none' : '1px solid var(--line-soft)',
        boxSizing: 'border-box',
      }}
    >
      {icon}
      <span style={{ flex: '1 1 0%', fontSize: 15, fontWeight: 700, color: 'var(--ink)' }}>
        {text}
      </span>
    </div>
  );
}

/** Ref 43 (`43-borrar-cuenta.html`): local wipe confirmation (Supabase deletion wired in F3). */
export function BorrarCuentaScreen({
  onBack,
  onWiped,
}: {
  onBack: () => void;
  onWiped: () => void;
}) {
  const { store, state, auth } = useSun();
  const { t, today, guardias, cobros, institutions } = state;
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useDirtyForm(confirm.length > 0);

  const canDelete = confirm.trim().toUpperCase() === 'BORRAR' && !busy;

  const handleDownloadBackup = async () => {
    const json = await store.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sun-backup-${today}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDelete = async () => {
    if (!canDelete) return;
    setErrorMsg(null);
    setBusy(true);
    const result = await auth.deleteAccount();
    setBusy(false);
    if (!result.ok) {
      setErrorMsg(result.message);
      return;
    }
    onWiped();
  };

  return (
    <div style={pageStyle}>
      <DatosHeader title={t.t('deleteAcc.title')} onBack={onBack} />

      <section
        style={{
          margin: '14px 16px 0',
          padding: 18,
          borderRadius: 26,
          background: 'var(--bad-bg)',
          color: 'var(--bad-dark)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <span
          style={{
            width: 44,
            height: 44,
            borderRadius: '50%',
            background: 'var(--bad)',
            color: 'var(--on-tone)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <SolIcon name="trash" size={22} sw={2.2} />
        </span>
        <h2
          style={{
            margin: '4px 0 0',
            ...DISPLAY,
            fontSize: 24,
            fontWeight: 800,
            letterSpacing: -0.6,
          }}
        >
          {t.t('deleteAcc.warnTitle')}
        </h2>
        <span style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.5 }}>
          {t.t('deleteAcc.warnBody')}
        </span>
      </section>

      <h2 style={{ ...eyebrow, margin: '16px 20px 8px' }}>{t.t('deleteAcc.willDelete')}</h2>
      <div
        style={{
          margin: '0px 16px',
          borderRadius: 22,
          background: 'var(--cell)',
          overflow: 'hidden',
        }}
      >
        <DeleteItemRow
          icon={<SolIcon name="cal" size={20} sw={2} style={{ flexShrink: 0 }} />}
          text={t.t('deleteAcc.itemGuardias', {
            guardias: guardias.length,
            cobros: cobros.length,
          })}
        />
        <DeleteItemRow
          icon={<SolIcon name="box" size={20} sw={2} style={{ flexShrink: 0 }} />}
          text={t.t('deleteAcc.itemInsts', { insts: institutions.length })}
        />
        <DeleteItemRow
          icon={<SolIcon name="user" size={20} sw={2} style={{ flexShrink: 0 }} />}
          text={t.t('deleteAcc.itemProfile')}
          last
        />
      </div>

      <section
        style={{ padding: '14px 16px 0', display: 'flex', flexDirection: 'column', gap: 10 }}
      >
        <button
          type="button"
          onClick={() => void handleDownloadBackup()}
          style={{
            margin: 0,
            padding: '10px 16px',
            minHeight: 56,
            borderRadius: 22,
            background: 'var(--cell)',
            border: '1.5px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            textAlign: 'left',
            fontFamily: 'inherit',
            color: 'var(--ink)',
          }}
        >
          <SolIcon name="download" size={20} sw={2} style={{ flexShrink: 0 }} />
          <div style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 15, fontWeight: 700 }}>{t.t('deleteAcc.backupFirst')}</span>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
              {t.t('deleteAcc.backupSub')}
            </span>
          </div>
          <SolIcon name="fwd" size={18} sw={2} color="var(--muted)" />
        </button>

        <SolField
          label={t.t('deleteAcc.confirmLabel')}
          value={confirm}
          onChange={setConfirm}
          placeholder="BORRAR"
          focused={confirm.length > 0}
        />
      </section>

      <div
        style={{
          margin: 'auto 22px 0px',
          paddingTop: 24,
          paddingBottom: 18,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          alignItems: 'stretch',
        }}
      >
        <SolBtn kind="bad" h={56} disabled={!canDelete} onClick={() => void handleDelete()}>
          {t.t('deleteAcc.confirmCta')}
        </SolBtn>
        {errorMsg && (
          <span
            role="alert"
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: 'var(--bad-ink)',
              textAlign: 'center',
            }}
          >
            {errorMsg}
          </span>
        )}
        <span
          style={{
            alignSelf: 'center',
            minHeight: 36,
            display: 'flex',
            alignItems: 'center',
            fontSize: 13.5,
            fontWeight: 700,
            color: 'var(--muted)',
            textAlign: 'center',
          }}
        >
          {t.t('deleteAcc.webLink')}
        </span>
      </div>
    </div>
  );
}
