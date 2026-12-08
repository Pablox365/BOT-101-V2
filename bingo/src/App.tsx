import { useEffect, useState } from 'react';

import { Admin } from './screens/Admin';
import { Cam } from './screens/Cam';
import { Home } from './screens/Home';
import { Player } from './screens/Player';

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => {
      setHash(location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export function App() {
  const parts = useHash().replace(/^#\/?/, '').split('/');
  const code = (parts[1] ?? '').toUpperCase();
  if (parts[0] === 'admin' && code) return <Admin key={code} code={code} />;
  if (parts[0] === 'j' && code) return <Player key={code} code={code} />;
  if (parts[0] === 'cam' && code && parts[2]) return <Cam key={code} code={code} adminKey={parts[2]} />;
  return <Home />;
}
