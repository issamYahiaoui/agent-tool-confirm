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

const REPO = 'https://github.com/issamYahiaoui/agent-tool-confirm';
const ALL_PROJECTS = 'https://agent-stack.mr-issam-yahiaoui.workers.dev';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: restoreTheme }} />
      </head>
      <body>
        <header className="top">
          <div className="wrap">
            <span className="brand">Countersign</span>
            <nav aria-label="Main">
              <a href={ALL_PROJECTS} data-keep>
                All projects
              </a>
              <a href={REPO} data-keep>
                GitHub
              </a>
            </nav>
            <ThemeButton />
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
