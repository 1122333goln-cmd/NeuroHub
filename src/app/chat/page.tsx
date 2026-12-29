import type { Metadata } from 'next';
import { ChatStudio } from '@/components/ChatStudio';

export const metadata: Metadata = {
  title: 'Рабочая студия',
  description:
    'Чат со всеми нейросетями, режим сравнения моделей и Live Preview сгенерированного кода.',
  alternates: { canonical: '/chat' },
};

export default function ChatPage() {
  return <ChatStudio />;
}
