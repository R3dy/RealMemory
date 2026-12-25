import { Navigate, Route, Routes } from 'react-router';
import AppShell from './components/shell/AppShell';
import Home from './pages/Home';
import Memories from './pages/Memories';
import Brain from './pages/Brain';
import Health from './pages/Health';

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Home />} />
        <Route path="memories" element={<Memories />} />
        <Route path="memories/:id" element={<Memories />} />
        <Route path="live" element={<Brain />} />
        <Route path="health" element={<Health />} />
        {/* older links keep working */}
        <Route path="brain" element={<Navigate to="/live" replace />} />
        <Route path="vitals" element={<Navigate to="/health" replace />} />
        <Route path="domains" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
