import React, { createContext, useContext, useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { setSpinnerRef } from '../utils/spinner';

const GlobalSpinnerContext = createContext(null);

export function GlobalSpinnerProvider({ children }) {
  const [loading, setLoading] = useState(false);
  const countRef = useRef(0);

  const show = useCallback(() => {
    countRef.current += 1;
    setLoading(true);
  }, []);

  const hide = useCallback(() => {
    countRef.current = Math.max(0, countRef.current - 1);
    if (countRef.current === 0) {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSpinnerRef({ show, hide });
    return () => setSpinnerRef(null);
  }, [show, hide]);

  const value = useMemo(() => ({ loading, show, hide }), [loading, show, hide]);

  return (
    <GlobalSpinnerContext.Provider value={value}>
      {children}
    </GlobalSpinnerContext.Provider>
  );
}

export function useGlobalSpinner() {
  const ctx = useContext(GlobalSpinnerContext);
  if (!ctx) {
    throw new Error('useGlobalSpinner must be used within GlobalSpinnerProvider');
  }
  return ctx;
}
