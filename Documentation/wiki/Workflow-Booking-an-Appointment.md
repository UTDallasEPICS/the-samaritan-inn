# Booking an Appointment with an Empowerment Coach

**Who:** Everyone (mainly residents)

## Pages involved

| Page | Path | What happens there |
| --- | --- | --- |
| Home | `/` | "Appointments" card links to the coach directory |
| Empowerment Coaches | `/empowerment-coaches` | Search all coaches and choose one to book |
| Book an Appointment | `/appointments/calendar-form` | Pick a start time and length (Salesforce mode only) |
| My Appointments | `/appointments` | See your upcoming appointments |

## Steps

1. Open **Appointments** in the menu, which goes to **Empowerment Coaches**.
2. Find your coach (search by name, title or room) and choose **Book an Appointment**. Residents are not assigned a coach; they pick one here.
3. What happens next depends on how the site is set up (`CASEWORKER_SOURCE` in `.env`):
   - **Coach directory kept in the app** (`CASEWORKER_SOURCE="local"`): the button opens the coach's Microsoft Bookings page in a new tab, and the booking is made there.
   - **Coaches from Salesforce** (default): the button opens the **Book an Appointment** page with that coach selected. Choose a start time, then a length, and submit. The appointment is created on the coach's Salesforce calendar.
4. After booking in the app, the link to **My Appointments** shows your upcoming appointments.
