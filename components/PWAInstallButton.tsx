'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download } from 'lucide-react';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

export function PWAInstallButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [topActions, setTopActions] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const findTopActions = () => {
      const next = document.querySelector<HTMLElement>('.top-actions');
      setTopActions(current => current === next ? current : next);
    };
    findTopActions();
    const observer = new MutationObserver(findTopActions);
    observer.observe(document.body, { childList: true, subtree: true });

    const standalone = window.matchMedia('(display-mode: standalone)');
    const syncInstalledState = () => {
      setInstalled(standalone.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    };
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setShowHelp(false);
    };

    syncInstalledState();
    standalone.addEventListener('change', syncInstalledState);
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      observer.disconnect();
      standalone.removeEventListener('change', syncInstalledState);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  async function installApp() {
    if (!installPrompt) {
      setShowHelp(open => !open);
      return;
    }
    const prompt = installPrompt;
    setInstallPrompt(null);
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
  }

  if (installed) return null;

  const button = (
    <div className="pwa-install-wrap">
      <button type="button" className="button button-outline button-small pwa-install-button" onClick={() => void installApp()} aria-label="Install Qlipzagram" title="Install Qlipzagram" aria-expanded={showHelp}>
        <Download aria-hidden="true" size={16} />
        <span className="pwa-install-label">Install</span>
      </button>
      {showHelp && <div className="pwa-install-help" role="status">
        <strong>Install Qlipzagram</strong>
        <span>Open your browser menu and choose “Install app” or “Add to Home Screen”.</span>
        <button type="button" className="text-button" onClick={() => setShowHelp(false)}>Got it</button>
      </div>}
    </div>
  );

  return topActions ? createPortal(button, topActions) : <div className="pwa-install-global">{button}</div>;
}
