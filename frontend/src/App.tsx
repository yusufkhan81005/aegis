import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { RequireAuth } from "./components/RequireAuth";
import { EvaluationDashboard } from "./pages/EvaluationDashboard";
import { Guide } from "./pages/Guide";
import { GuardianInbox } from "./pages/GuardianInbox";
import { IncidentDetail } from "./pages/IncidentDetail";
import { IncidentReport } from "./pages/IncidentReport";
import { JourneySim } from "./pages/JourneySim";
import { Login } from "./pages/Login";
import { UserHome } from "./pages/UserHome";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: true,
      staleTime: 1000,
    },
  },
});

function NotFound() {
  return (
    <div className="card mx-auto max-w-lg text-center">
      <h1 className="text-xl font-bold text-white">Page not found</h1>
      <p className="muted mt-2">That page does not exist in the demo.</p>
      <a href="/" className="btn btn-primary mt-4">
        Go home
      </a>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route path="/" element={<UserHome />} />
            <Route path="/journey" element={<JourneySim />} />
            <Route path="/inbox" element={<GuardianInbox />} />
            <Route path="/incidents/:incidentId" element={<IncidentDetail />} />
            <Route path="/incidents/:incidentId/report" element={<IncidentReport />} />
            <Route path="/evaluation" element={<EvaluationDashboard />} />
            <Route path="/guide" element={<Guide />} />
            <Route path="/home" element={<Navigate to="/" replace />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
