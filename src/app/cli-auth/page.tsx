import type { Metadata } from 'next';
import { CliAuthView } from '@/components/CliAuthView';

export const metadata: Metadata = {
  title: 'Подключение агента',
  description: 'Связывание CLI-агента NEUROHUB Code с вашим аккаунтом.',
  alternates: { canonical: '/cli-auth' },
  // Служебная страница связывания — из индекса исключаем.
  robots: { index: false, follow: false },
};

/** Локальный порт агента и одноразовый state, который генерирует CLI. */
const STATE_PATTERN = /^[a-f0-9]{16,64}$/i;

export default function CliAuthPage({
  searchParams,
}: {
  searchParams: { port?: string; state?: string };
}) {
  const port = Number(searchParams.port);
  const state = (searchParams.state ?? '').trim();
  const valid =
    Number.isInteger(port) && port >= 1024 && port <= 65535 && STATE_PATTERN.test(state);

  return (
    <div className="container-page flex flex-1 items-center justify-center py-10 sm:py-16">
      {valid ? (
        <CliAuthView port={port} state={state} />
      ) : (
        <div className="glass-strong w-full max-w-md p-6 text-center sm:p-8">
          <h1 className="text-lg font-semibold">Ссылка недействительна</h1>
          <p className="mt-2 text-sm text-zinc-400">
            Откройте подключение заново командой <span className="text-accent-400">neurohub login</span>{' '}
            в терминале.
          </p>
        </div>
      )}
    </div>
  );
}
