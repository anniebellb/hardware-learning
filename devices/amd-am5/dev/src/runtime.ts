// Local stand-in for Mindsmith's '@/runtime'.
export function useRuntime() {
  return {
    complete: (exitId?: string) => { console.log('[runtime] complete', exitId ?? ''); (window as any).__completed = true; },
    emit: (name: string, detail?: unknown) => { console.log('[runtime] emit', name, JSON.stringify(detail)); ((window as any).__events ||= []).push([name, detail]); },
    playNarration: () => {}, theme: 'light',
  };
}
