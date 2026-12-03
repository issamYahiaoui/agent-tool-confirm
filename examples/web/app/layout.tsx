import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ThemeButton } from '@/components/theme-button';
import { THEME_KEY } from '@/lib/theme';
import './globals.css';

export const metadata: Metadata = {
  title: 'Countersign example',
  description: 'Approve or reject a destructive agent tool call. The model cannot change the arguments.',
};

// Applies a saved light theme before the first paint; without one the page stays dark.
const restoreTheme = `try{if(localStorage.getItem('${THEME_KEY}')==='light')document.documentElement.dataset.theme='light'}catch(e){}`;

const link =
  'inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-2.5 text-sm font-medium hover:bg-surface-2 sm:px-3.5 sm:text-[15px]';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: restoreTheme }} />
      </head>
      <body>
        <header className="border-b border-rule">
          <div className="mx-auto flex min-h-16 max-w-5xl items-center gap-1 px-4">
            <span className="font-heading mr-auto text-lg font-semibold tracking-tight sm:text-xl">
              Countersign
            </span>
            <a className={link} href="https://github.com/issamYahiaoui/agent-tool-confirm">
              GitHub
            </a>
            <a className={link} href="https://agent-stack.mr-issam-yahiaoui.workers.dev">
              All projects
            </a>
            <ThemeButton />
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
