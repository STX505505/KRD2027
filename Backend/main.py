import logging
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.admin import setup_admin
from app.auth import router as auth_router
from app.auth import setup_test_auth
from app.catalog import router as catalog_router
from app.dashboard import setup_dashboard
from app.database import setup_database
from app.logging_config import configure_logging
from app.middleware_profiling import profile_when_requested
from app.middleware_request_counter import setup_request_counter
from app.reservations import coupon_router, router as reservations_router

APP_NAME = os.getenv("APP_NAME", "icare-thankyou-backend")

configure_logging(log_dir="logs")
logger = logging.getLogger(__name__)

app = FastAPI(title="iCare API")
app.include_router(auth_router)
setup_test_auth(app)
app.include_router(catalog_router)
app.include_router(reservations_router)
app.include_router(coupon_router)
setup_database(app)

# Allow browser requests from any origin. Credentials are intentionally disabled
# because wildcard origins cannot be combined safely with credentialed requests.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
async def health_check() -> dict[str, str]:
    return {"status": "ok"}

# Register profiling middleware
app.middleware("http")(profile_when_requested)

# Register request counter middleware and background flusher
setup_request_counter(app, app_name=APP_NAME)
setup_dashboard(app, app_name=APP_NAME)
setup_admin(app)
