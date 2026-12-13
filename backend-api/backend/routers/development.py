"""Local Workspace identity. Production never installs this module."""

import asyncio
import os
import re
from datetime import timedelta
from functools import cache
from ipaddress import IPv4Address
from pathlib import Path
from uuid import UUID

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from api import auth_helpers, base, helpers, models, schemas
from api.database import aget_read_db, aget_write_db
from routers import pro_helpers
from routers.pro.index import get_user
from utilities.config import settings


@cache
def host_peers() -> set[str]:
    # Published loopback ports reach nginx from the Docker bridge gateway.
    peers = {"127.0.0.1"}
    try:
        for line in Path("/proc/net/route").read_text().splitlines()[1:]:
            _, destination, gateway, *_ = line.split()
            if destination == "00000000" and gateway != "00000000":
                peers.add(str(IPv4Address(bytes.fromhex(gateway)[::-1])))
    except (OSError, ValueError):
        return {"127.0.0.1"}
    return peers


def require_local(request: Request) -> None:
    host = request.headers.get("x-workspace-host", "")
    origin = request.headers.get("origin")
    if (
        request.headers.get("x-workspace-peer") not in host_peers()
        or not re.fullmatch(r"(localhost|127\.0\.0\.1)(:[0-9]+)?", host)
        or request.headers.get("x-workspace-site") != "same-origin"
        or (origin != f"http://{host}" and (origin or request.method != "GET"))
    ):
        raise HTTPException(status_code=403)


class DevelopmentOwner:
    """Keep the internal session key required by modeling entirely on the server."""

    def __init__(self):
        self.lock = asyncio.Lock()
        self.key = None
        self.expires = base.get_now()

    async def resolve(self, db: AsyncSession, owner: UUID) -> str:
        async with self.lock:
            now = base.get_now()
            if self.key and self.expires > now and await db.get(models.Session, UUID(self.key)):
                return self.key
            await db.execute(delete(models.Session).where(
                models.Session.source == "local-development",
                models.Session.expiration_date <= now,
            ))
            duration = timedelta(hours=12)
            self.key = await auth_helpers.create_login_token(
                db, owner, expires_delta=duration, pro=True, source="local-development"
            )
            self.expires = now + duration
            return self.key

    async def token(self, request: Request, db: AsyncSession = Depends(aget_write_db)) -> str:
        if request.headers.get("authorization") != "Bearer development":
            return await auth_helpers.oauth2_scheme(request)
        require_local(request)
        if request.url.path.startswith(("/pro/workspace-mcp/", "/pro/mcp-servers")):
            raise HTTPException(status_code=403)
        if self.key and self.expires > base.get_now():
            return self.key
        owner = await account(db)
        return await self.resolve(db, owner.uuid)


async def account(db: AsyncSession):
    query = helpers.get_user_pro_query(os.environ["OPENBB_ADMIN_EMAIL"])
    row = (await db.execute(query)).first()
    if not row or not row.confirmed or not row.permissions_uuid:
        raise HTTPException(status_code=503, detail="Development owner unavailable")
    return schemas.UserProSchema.model_validate(row)


def filter_credentials(user):
    # Do not hydrate saved provider credentials in a passwordless browser.
    for field in ("openaiApiKey", "perplexityApiKey"):
        if user.pro_display_settings.model_extra:
            user.pro_display_settings.model_extra.pop(field, None)
    user.api_sources = [
        source for source in user.api_sources
        if not (source.endpointHeaders or source.url.username or source.url.password or source.url.query)
    ]


async def workspace_data(db, owner, key):
    current = await auth_helpers.GetCurrentUser.call_logic(key, **auth_helpers.CURRENT_PRO_USER)
    if settings.is_onprem() and isinstance(current.ApiSource, list):
        query = select(models.ApiSource).where(models.ApiSource.entity_uuid == owner.entity_uuid)
        current.ApiSource.extend((await db.execute(query)).scalars().all())
    user = await pro_helpers.set_pro_user_data(current, db)
    user.widget_metadata = await pro_helpers.get_widget_metadata(db=db, user=owner)
    filter_credentials(user)
    return {
        "uuid": owner.uuid, "email": owner.email, "username": owner.username,
        "role": owner.role, "entity_name": owner.name, "user": user,
        "is_trial_entity": False, "is_first_login": False,
        "can_submit_marketplace": bool(owner.is_superuser or owner.can_submit_marketplace),
        "enabled_widget_bundles": await pro_helpers.get_enabled_widget_bundles(db, owner),
        "feature_entitlements": await pro_helpers.get_entitlement(db, owner.uuid),
        "usage": await helpers.get_user_usage(owner),
        "dash_sync": await pro_helpers.get_dashboards_complete(owner),
        "entity_theme_settings": await pro_helpers.get_entity_theme_settings(db, owner.entity_uuid),
        "user_apps": await pro_helpers.get_user_apps_complete(owner),
        "user_skills": await pro_helpers.get_user_skill_state(db, owner.uuid),
        "copilot_chats": await pro_helpers.get_copilot_chats(db, owner.uuid),
        "custom_copilots": [],
        "questions_history": await pro_helpers.get_user_questions_history(db, owner.uuid),
        "mcp_servers": [],
        "trading_view": await pro_helpers.get_trading_view_state(db, owner),
        "developer_onboarding_info": await pro_helpers.get_developer_onboarding_info(db, owner),
    }


def install(app: FastAPI):
    identity = DevelopmentOwner()
    app.dependency_overrides[auth_helpers.oauth2_scheme] = identity.token

    # Register before the normal router so refreshes apply the same field policy.
    @app.get("/pro/user", response_model=schemas.ProUserReturn, include_in_schema=False)
    async def refresh(
        request: Request,
        db: AsyncSession = Depends(aget_read_db),
        user=Depends(auth_helpers.GetCurrentUser(**auth_helpers.CURRENT_PRO_USER)),
    ):
        result = await get_user(db, user)
        if request.headers.get("authorization") == "Bearer development":
            filter_credentials(result)
        return result

    @app.post("/pro/development", include_in_schema=False)
    async def context(request: Request, response: Response, db: AsyncSession = Depends(aget_write_db)):
        require_local(request)
        owner = await account(db)
        key = await identity.resolve(db, owner.uuid)
        response.headers["Cache-Control"] = "no-store"
        return await workspace_data(db, owner, key)
