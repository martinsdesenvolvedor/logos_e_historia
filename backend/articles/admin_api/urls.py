from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import ads, encyclopedia, search_admin, views

router = DefaultRouter()
router.register("articles", views.ArticleViewSet, basename="admin-article")
router.register("categories", views.CategoryViewSet, basename="admin-category")
router.register("themes", views.ThemeViewSet, basename="admin-theme")
router.register("media", views.MediaViewSet, basename="admin-media")
router.register("comments", views.CommentViewSet, basename="admin-comment")
router.register("contacts", views.ContactViewSet, basename="admin-contact")
router.register("newsletter", views.NewsletterViewSet, basename="admin-newsletter")
router.register("users", views.UserViewSet, basename="admin-user")
router.register("ads", views.AdPlacementViewSet, basename="admin-ads")
router.register("ad-advertisers", ads.AdvertiserViewSet, basename="admin-ad-advertiser")
router.register("ad-campaigns", ads.AdCampaignViewSet, basename="admin-ad-campaign")
router.register("ad-creatives", ads.AdCreativeViewSet, basename="admin-ad-creative")
router.register("audit", views.AuditViewSet, basename="admin-audit")
router.register("books", views.BookViewSet, basename="admin-book")
router.register("people", encyclopedia.PersonViewSet, basename="admin-person")
router.register("events", encyclopedia.EventViewSet, basename="admin-event")
router.register("timeline", encyclopedia.TimelineEntryViewSet, basename="admin-timeline")
router.register("glossary", encyclopedia.GlossaryTermViewSet, basename="admin-glossary")
router.register("documents", encyclopedia.HistoricalDocumentViewSet, basename="admin-document")
router.register("document-types", encyclopedia.DocumentTypeViewSet, basename="admin-document-type")
router.register("periods", encyclopedia.PeriodViewSet, basename="admin-period")
router.register("areas", encyclopedia.AreaViewSet, basename="admin-area")
router.register("references", encyclopedia.ReferenceViewSet, basename="admin-reference")

urlpatterns = [
    path("session/", views.SessionView.as_view()),
    path("dashboard/", views.DashboardView.as_view()),
    path("search/", search_admin.SearchIndexView.as_view()),
    path("home/", views.HomeSettingsView.as_view()),
    path("ad-settings/", ads.AdSettingsView.as_view()),
    path("ad-settings/restore/", ads.AdSettingsRestoreView.as_view()),
    path("ad-settings/simulate/", ads.AdSimulateView.as_view()),
    path("ad-creative-upload/", ads.AdCreativeUploadView.as_view()),
    path("ad-report/", ads.AdReportView.as_view()),
    path("profile/", views.ProfileView.as_view()),
    path("lookup/<str:kind>/", encyclopedia.LookupView.as_view()),
    path("", include(router.urls)),
]
