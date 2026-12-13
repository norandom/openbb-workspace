import { useLocation, useNavigate } from "react-router-dom";

export function usePersonalReplay() {
  const location = useLocation();
  const navigate = useNavigate();
  const { personal, widget, ...rest } = location.state ?? {};
  const active =
    typeof personal === "string" &&
    /^[\da-f-]{36}$/i.test(personal) &&
    typeof widget === "string";
  function dismiss() {
    if (active) navigate(location, { replace: true, state: rest });
  }
  return { active, personal: active ? personal : undefined, widget, dismiss };
}
