import type { Translator } from '@sun/i18n';
import { PRIVACY_POLICY_URL, TERMS_URL } from '../legal';

/** Under the button that signs in or creates an account: what the person accepts by going on. */
export function LegalNote({ t }: { t: Translator }) {
  const links: Record<string, { href: string; label: string }> = {
    '[terms]': { href: TERMS_URL, label: t.t('sobre.terms') },
    '[privacy]': { href: PRIVACY_POLICY_URL, label: t.t('sobre.privacy') },
  };
  return (
    <p
      style={{
        margin: 0,
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 1.5,
        textAlign: 'center',
        color: 'var(--muted)',
      }}
    >
      {t
        .t('sobre.accept', { terms: '[terms]', privacy: '[privacy]' })
        .split(/(\[terms\]|\[privacy\])/)
        .map((part) => {
          const link = links[part];
          return link ? (
            <a
              key={part}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--ink)', fontWeight: 800 }}
            >
              {link.label}
            </a>
          ) : (
            part
          );
        })}
    </p>
  );
}
