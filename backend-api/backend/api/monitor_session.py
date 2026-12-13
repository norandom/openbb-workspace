"""Bind monitor reads to the authenticated Workspace login."""

import hmac
from uuid import UUID

from api.auth_helpers import CustomRow, GetCurrentUser, credentials_exception

_SCOPE_DOMAIN = b"qopenbb:monitor:session:v1\x00"


def verified_session_id(user: CustomRow) -> UUID:
    token = getattr(user, "token", None)
    if not isinstance(token, UUID):
        raise ValueError("Monitor session unavailable")
    return token


def monitor_scope(key: bytes, session_id: UUID) -> str:
    """Separate the cache scope from every other use of the assertion key."""
    return hmac.digest(key, _SCOPE_DOMAIN + session_id.bytes, "sha256").hex()


async def recheck_monitor_session(user: CustomRow) -> None:
    session_id = verified_session_id(user)
    current = await GetCurrentUser.call_logic(str(session_id), ["uuid"], [])
    if current.uuid != user.uuid or current.token != session_id:
        raise credentials_exception
