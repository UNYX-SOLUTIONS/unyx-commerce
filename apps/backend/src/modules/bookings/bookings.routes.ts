import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { requireAuth } from "../../middleware/auth.js";
import { requireCmsPermission } from "../cms/authorization.js";
import { requireSiteModule, requireStorefrontModule } from "../provisioning/siteModules.js";
import * as controller from "./bookings.controller.js";

export const bookingsAdminRouter = Router();
bookingsAdminRouter.use(requireAuth, requireSiteModule("BOOKINGS"));
const read = requireCmsPermission("cms:read");
const write = requireCmsPermission("cms:publish");

bookingsAdminRouter.get("/services", read, controller.listServices);
bookingsAdminRouter.post("/services", write, controller.createService);
bookingsAdminRouter.get("/services/:id", read, controller.getService);
bookingsAdminRouter.put("/services/:id", write, controller.updateService);
bookingsAdminRouter.delete("/services/:id", write, controller.deleteService);

bookingsAdminRouter.get("/resources", read, controller.listResources);
bookingsAdminRouter.post("/resources", write, controller.createResource);
bookingsAdminRouter.put("/resources/:id", write, controller.updateResource);
bookingsAdminRouter.delete("/resources/:id", write, controller.deleteResource);

bookingsAdminRouter.get("/schedules", read, controller.listSchedules);
bookingsAdminRouter.post("/schedules", write, controller.createSchedule);
bookingsAdminRouter.put("/schedules/:id", write, controller.updateSchedule);
bookingsAdminRouter.delete("/schedules/:id", write, controller.deleteSchedule);

bookingsAdminRouter.get("/exceptions", read, controller.listExceptions);
bookingsAdminRouter.post("/exceptions", write, controller.createException);
bookingsAdminRouter.put("/exceptions/:id", write, controller.updateException);
bookingsAdminRouter.delete("/exceptions/:id", write, controller.deleteException);

bookingsAdminRouter.get("/availability/:serviceId", read, controller.adminAvailability);
bookingsAdminRouter.get("/calendar", read, controller.getCalendar);
bookingsAdminRouter.get("/", read, controller.listBookings);
bookingsAdminRouter.post("/", write, controller.createBooking);
bookingsAdminRouter.get("/:id", read, controller.getBooking);
bookingsAdminRouter.get("/:id/history", read, controller.getBookingHistory);
bookingsAdminRouter.post("/:id/reschedule", write, controller.rescheduleBooking);
bookingsAdminRouter.post("/:id/cancel", write, controller.cancelBooking);
bookingsAdminRouter.post("/:id/complete", write, controller.completeBooking);
bookingsAdminRouter.post("/:id/no-show", write, controller.markNoShow);
bookingsAdminRouter.put("/:id/notes", write, controller.updateBookingNotes);
bookingsAdminRouter.post("/:id/meeting-link", write, controller.setMeetingLink);
bookingsAdminRouter.post("/:id/resolve", write, controller.resolveBooking);

export const bookingsStorefrontRouter = Router();
const generalLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
bookingsStorefrontRouter.use("/:siteKey/bookings", requireStorefrontModule("BOOKINGS"));
const holdLimiter = rateLimit({ windowMs: 60_000, limit: 45, standardHeaders: true, legacyHeaders: false });
const checkoutLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });
const actionLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

bookingsStorefrontRouter.get("/:siteKey/bookings/services", generalLimiter, controller.publicListServices);
bookingsStorefrontRouter.get("/:siteKey/bookings/services/:slug", generalLimiter, controller.publicGetService);
bookingsStorefrontRouter.get("/:siteKey/bookings/services/:slug/availability", generalLimiter, controller.publicAvailability);
bookingsStorefrontRouter.post("/:siteKey/bookings/holds", holdLimiter, controller.publicCreateHold);
bookingsStorefrontRouter.get("/:siteKey/bookings/holds/current", generalLimiter, controller.publicGetHold);
bookingsStorefrontRouter.post("/:siteKey/bookings/holds/release", generalLimiter, controller.publicReleaseHold);
bookingsStorefrontRouter.post("/:siteKey/bookings/checkout", checkoutLimiter, controller.publicCheckout);
bookingsStorefrontRouter.get("/:siteKey/bookings/confirmation/:identifier", generalLimiter, controller.publicConfirmation);
bookingsStorefrontRouter.get("/:siteKey/bookings/mine", generalLimiter, controller.publicMyBookings);
bookingsStorefrontRouter.get("/:siteKey/bookings/mine/:id", generalLimiter, controller.publicMyBooking);
bookingsStorefrontRouter.post("/:siteKey/bookings/mine/:id/reschedule", actionLimiter, controller.publicRescheduleMyBooking);
bookingsStorefrontRouter.post("/:siteKey/bookings/mine/:id/cancel", actionLimiter, controller.publicCancelMyBooking);
bookingsStorefrontRouter.get("/:siteKey/bookings/:bookingNumber/calendar.ics", generalLimiter, controller.publicDownloadIcs);
