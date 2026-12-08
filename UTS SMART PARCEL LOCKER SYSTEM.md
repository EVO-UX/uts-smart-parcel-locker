# **UTS SMART PARCEL LOCKER SYSTEM**

## **Complete System Requirements, Architecture and Operational Workflow**

---

# **1\. Project Overview**

The UTS Smart Parcel Locker System is an Internet of Things (IoT)-based parcel management system integrated with cloud computing. It is designed to provide students with a convenient, automated and secure method of collecting parcels at the University of Technology Sarawak (UTS).

Students can use an online dashboard to check whether they have any parcels waiting for collection. If a parcel is available, the dashboard will display the parcel quantity and assigned locker location. Students can then proceed to the physical locker and scan their registered student RFID card to collect their parcels.

Administrators can manage the entire parcel locker system through an online administrator dashboard, including assigning parcels, remotely opening lockers, monitoring locker occupancy and reviewing activity logs.

The ESP32 microcontroller controls the physical locker hardware and communicates with the cloud database to ensure that both dashboards display synchronized information.

---

# **2\. System Components**

The complete system consists of four main components.

## **2.1 User Dashboard**

The User Dashboard allows students to:

* View the locker layout.  
* View locker availability.  
* Search for parcels using their names.  
* Check their assigned parcel quantity.  
* Identify their assigned locker locations.  
* Receive parcel availability messages.  
* View automatically updated parcel information.

Students cannot remotely open lockers through the User Dashboard.

## **2.2 Administrator Dashboard**

The Administrator Dashboard allows authorized administrators to:

* Log in to the management system.  
* View the complete locker layout.  
* Monitor locker occupancy.  
* Assign parcels to students.  
* Select vacant lockers.  
* Remotely open lockers.  
* Perform administrator overrides.  
* Provide reasons for override operations.  
* Manage registered student information.  
* View activity logs.  
* Monitor ESP32 connectivity.  
* Monitor hardware and operation status.  
* Resolve locker status discrepancies.

Administrators do not need to scan RFID cards to perform authorized administrative operations.

## **2.3 ESP32 Embedded System**

The ESP32 is responsible for:

* Reading RFID cards.  
* Validating registered student identities.  
* Checking parcel assignments.  
* Displaying information on the TFT screen.  
* Controlling the servo motor.  
* Measuring distances using the ultrasonic sensor.  
* Detecting parcel presence and removal.  
* Managing automatic door opening and closing.  
* Managing countdowns and timeout reminders.  
* Receiving administrator commands.  
* Maintaining local persistent storage.  
* Generating activity records.  
* Synchronizing with the cloud database.

## **2.4 Cloud Computing System**

The cloud system is responsible for:

* Storing student information.  
* Storing parcel assignments.  
* Storing locker information.  
* Managing administrator authentication.  
* Storing activity logs.  
* Receiving hardware status updates.  
* Sending authorized commands to the ESP32.  
* Synchronizing both dashboards.  
* Providing remote website accessibility.

Recommended cloud technologies:

* Firebase Realtime Database.  
* Firebase Authentication.  
* Vercel hosting.  
* Secure backend functions where required.  
* HTTPS communication.

Alternative technologies may be considered if they better satisfy the project requirements.

---

# **3\. Overall System Architecture**

The system architecture is organized as follows:

```
Student                         Administrator
   |                                  |
   v                                  v
User Dashboard                 Admin Dashboard
   |                                  |
   +----------------+-----------------+
                    |
              Hosted Website
                 Vercel
                    |
                    v
          Firebase Cloud Database
           and Secure Backend
                    |
              Wi-Fi / HTTPS
                    |
                    v
                  ESP32
                    |
      +-------------+-------------+
      |             |             |
      v             v             v
 RFID Reader     TFT Screen    Servo Motor
                    |
                    v
             Ultrasonic Sensor
```

Both dashboards belong to the same website and share the same cloud database.

The ESP32 communicates with the cloud through Wi-Fi and HTTPS.

The website does not depend on the developer's computer remaining switched on after deployment.

However, the ESP32 must remain powered, and an internet connection is required for real-time cloud communication and remote administrator operations.

---

# **4\. Prototype Configuration**

## **4.1 Physical Locker Configuration**

The current prototype contains only one physical locker.

Physical Locker ID: 1

Display Name: Locker 01

The physical locker contains:

* One ESP32 microcontroller.  
* One TFT display.  
* One RFID reader.  
* One ultrasonic sensor.  
* One servo motor.  
* One physical locker door.

The existing component models, GPIO assignments, libraries and wiring configurations must be preserved unless a technical issue requires modification.

## **4.2 Dashboard Locker Configuration**

The website will display six locker slots to demonstrate the future scalability of the system.

| Locker | Type | Hardware Functionality |
| ----- | ----- | ----- |
| Locker 01 | Physical Locker | Fully functional |
| Locker 02 | Demonstration Placeholder | Non-functional |
| Locker 03 | Demonstration Placeholder | Non-functional |
| Locker 04 | Demonstration Placeholder | Non-functional |
| Locker 05 | Demonstration Placeholder | Non-functional |
| Locker 06 | Demonstration Placeholder | Non-functional |

Only Locker 01 is physically connected to the ESP32.

Lockers 02 to 06 must not execute actual hardware operations or generate false successful hardware confirmations.

The system architecture should support the future addition of more physical lockers.

---

# **5\. Initial System Data**

## **5.1 Registered Student**

The prototype contains only one registered student.

Student information:

* Student Name: Law.  
* Full Name: Use the exact registered name in the existing ESP32 project.  
* Student ID: Bcs24020044.  
* RFID UID: Use the existing registered RFID card UID.  
* Account Type: Student.  
* Initial Parcel Quantity: 1\.  
* Assigned Locker: Locker 01\.

The existing registered RFID UID must not be replaced with a randomly generated UID.

The previously included student, Evonne Tiong, is no longer required in the prototype.

The RFID test card represents Law's registered student card.

## **5.2 Administrator Account**

Prototype administrator information:

* Username: Law.  
* Password: 1234\.  
* Account Type: Administrator.  
* RFID Required: No.

The administrator and student are separate roles, even though both use the name Law.

The administrator account must be authenticated through the future website.

The prototype password must not be used as an ESP32 network credential or hardcoded into production firmware. A stronger password must be used for an actual deployment.

## **5.3 Initial Locker Information**

The initial locker record is:

| Field | Initial Value |
| ----- | ----- |
| Locker ID | 1 |
| Locker Name | Locker 01 |
| Occupancy Status | Occupied |
| Parcel Owner | Law |
| Student ID | Bcs24020044 |
| Parcel Quantity | 1 |
| Servo Angle | 0 degrees |
| Door Command Status | Closed |
| Expected Parcel Presence | Present |
| Expected Sensor Distance | Less than or equal to 8 cm |

A physical parcel must be placed inside Locker 01 before the initial collection demonstration.

If the stored locker status indicates Occupied but the ultrasonic sensor detects no parcel, the system must report a status discrepancy rather than automatically completing a collection.

---

# **6\. User Dashboard — Complete Workflow**

## **6.1 Step 1: Open the User Dashboard**

The student opens the Smart Parcel Locker website using a smartphone, tablet or computer.

The homepage displays:

```
UTS SMART PARCEL LOCKER

Find and collect your parcel.

Search your name:

[ Enter your name ] [ Search ]
```

The page also displays the complete six-locker layout.

Example:

```
+----------------+----------------+----------------+
|   LOCKER 01    |   LOCKER 02    |   LOCKER 03    |
|    OCCUPIED    |      DEMO      |      DEMO      |
|      Law       |       -        |       -        |
+----------------+----------------+----------------+
|   LOCKER 04    |   LOCKER 05    |   LOCKER 06    |
|      DEMO      |      DEMO      |      DEMO      |
|       -        |       -        |       -        |
+----------------+----------------+----------------+
```

The locker layout automatically reflects the information stored in the cloud database.

Recommended status colors:

| Status | Color |
| ----- | ----- |
| Vacant | Green |
| Occupied | Orange |
| Operation in Progress | Blue |
| Error | Red |
| Demo / Not Connected | Grey |

For the prototype, the locker slot can display the assigned receiver's name. For an actual public deployment, student names should be masked or protected appropriately.

Student IDs should not be publicly displayed.

## **6.2 Step 2: Search for a Parcel**

The student enters their name into the search bar.

Example:

```
Law
```

The dashboard queries the cloud database for active parcel assignments associated with the student's name.

The system retrieves:

* Student name.  
* Total parcel quantity.  
* Assigned locker locations.  
* Current parcel status.

The search should support case-insensitive matching.

If multiple students have the same name, an appropriate identity-selection or verification mechanism should be provided in the future.

## **6.3 Step 3: Parcel Found**

If a matching parcel assignment exists, the dashboard displays a pop-up message.

```
PARCEL FOUND

Student: Law

Total Parcels: 1

Locker Location: Locker 01

Your parcel is ready for collection.

Please proceed to the locker and
tap your student card.
```

The corresponding locker should also be highlighted in the locker layout.

The system should support multiple parcel assignments in different lockers in the future.

However, the current prototype only supports one physical locker and one active parcel assignment.

## **6.4 Step 4: No Parcel Found**

If no matching parcel assignment exists, the dashboard displays:

```
NO PARCEL FOUND

There are currently no parcels
assigned to this student.

Please check again later.
```

No physical hardware operation will be triggered.

## **6.5 Step 5: Proceed to the Physical Locker**

After confirming that a parcel is available, the student proceeds to the physical locker.

The student must scan their registered RFID card to collect the parcel.

The User Dashboard does not provide an Open Locker button.

Knowing the student's name or locker number must not grant permission to open the locker.

## **6.6 Step 6: Automatic Dashboard Update**

After the student successfully collects the parcel, the ESP32 updates the locker status through the cloud database.

The User Dashboard automatically updates:

* Locker status.  
* Parcel owner.  
* Parcel quantity.  
* Parcel availability.

If the student searches for their name again, the system displays No Parcel Found.

No manual website refresh should be required while the dashboard is connected to real-time database updates.

---

# **7\. ESP32 System Initialization Flow**

When the ESP32 is powered on, the following initialization process occurs:

1. Initialize the microcontroller.  
2. Initialize serial communication.  
3. Initialize the TFT display.  
4. Initialize the RFID reader.  
5. Initialize the ultrasonic sensor.  
6. Initialize the servo motor controller.  
7. Initialize non-volatile storage.  
8. Load registered student information.  
9. Load locker occupancy and parcel assignments.  
10. Check whether a previous operation was interrupted.  
11. Validate available hardware information.  
12. Initialize the cloud communication interface when implemented.  
13. Enter the normal idle state if no critical errors exist.

The TFT displays:

```
UTS SMART PARCEL LOCKER

Initializing system...

Please wait.
```

If a critical component fails, the system displays an appropriate error message.

The system must not pretend that initialization was successful when a required component is unavailable.

If an interrupted operation is detected after a reboot, the system should enter a recovery state instead of blindly moving the servo.

---

# **8\. TFT Screen — Normal Idle Status**

The TFT screen must use landscape or horizontal orientation.

The normal idle screen must have:

* A light-blue background.  
* The actual University of Technology Sarawak logo.  
* Dark navy text.  
* A clean and professional layout.  
* Centered instructions.  
* English language.

The original UTS logo image will be uploaded into the VS Code project.

The firmware must use the actual uploaded image, not a manually recreated logo.

The logo should maintain its original aspect ratio and must not appear stretched or distorted.

The idle screen displays:

```
+--------------------------------------+
|                                      |
|              [UTS LOGO]              |
|                                      |
|         SMART PARCEL LOCKER          |
|                                      |
|         Tap your student card        |
|         to collect your parcel       |
|                                      |
+--------------------------------------+
```

The UTS logo is only required on the idle screen.

The display should remain stable without unnecessary flickering or continuous full-screen refreshing.

---

# **9\. Student Parcel Collection — Complete ESP32 Workflow**

## **9.1 Step 1: Student Scans RFID Card**

The student approaches the locker and taps their registered RFID card against the RFID reader.

The RFID reader reads the card's UID and passes it to the ESP32.

The ESP32 checks whether the card UID matches a registered student record.

```
RFID Card Scanned
        |
        v
Read Card UID
        |
        v
Search Registered Student Records
        |
        v
Validate Student Identity
```

The ESP32 should prevent repeated scans when the same card remains near the reader.

## **9.2 Step 2: Validate Student Identity**

The ESP32 checks:

* Whether the RFID card is registered.  
* Whether the registered student has an active parcel.  
* Which locker is assigned to the student.  
* Whether the locker is available for collection.  
* Whether another operation is currently active.  
* Whether the local parcel assignment is consistent with the sensor reading.

Only a registered student with an authorized parcel assignment may initiate student collection.

## **9.3 Step 3: Access Granted**

If the RFID card belongs to Law and an active parcel is assigned to Locker 01, the TFT displays:

```
+--------------------------------------+
|           ACCESS GRANTED             |
|                                      |
|          Welcome, [Full Name]        |
|       Student ID: Bcs24020044        |
|                                      |
|          YOUR PARCEL IS IN           |
|                                      |
|              LOCKER 01               |
|                                      |
|      Please collect your parcel.     |
+--------------------------------------+
```

The student's full registered name should be displayed where screen space allows.

The ESP32 records the successful RFID authorization event.

## **9.4 Step 4: Open the Locker Door**

The ESP32 sends an opening command to the servo motor.

Servo configuration:

* Closed position: 0 degrees.  
* Open position: 100 degrees.  
* Movement style: Smooth incremental movement.

```
Closed Position                  Open Position

      0°  ---------------------------> 100°
```

The servo must move smoothly instead of changing its position abruptly.

The system changes its operational state to COLLECTION\_OPENING and then COLLECTION\_WAITING.

The parcel assignment remains active.

The locker must not become Vacant simply because the door has opened.

## **9.5 Step 5: Monitor Parcel Presence**

After the servo reaches its commanded open position, the ESP32 continuously monitors the ultrasonic sensor.

The standardized parcel detection threshold is 8 cm.

| Sensor Distance | Interpretation |
| ----- | ----- |
| Less than or equal to 8 cm | Parcel present |
| Greater than 8 cm | Parcel absent |
| Invalid reading | Unknown |
| No echo / Timeout | Unknown |

Example:

```
Ultrasonic sensor reading: 5 cm

Parcel status: Present

Locker remains open.
```

The TFT displays:

```
LOCKER 01

Please collect your parcel.

Locker door is open.
```

## **9.6 Step 6: Detect Parcel Removal**

When the student removes the parcel, the ultrasonic distance should increase beyond 8 cm.

Example:

```
Before removal: 5 cm

After removal: 16 cm
```

The ESP32 begins a continuous five-second confirmation period.

The locker must not close immediately after a single distance measurement exceeds 8 cm.

## **9.7 Step 7: Five-Second Closing Countdown**

The TFT displays:

```
+--------------------------------------+
|                                      |
|           LOCKER CLOSING             |
|                                      |
|                  5                   |
|                                      |
|       Please keep your hands clear.  |
|                                      |
+--------------------------------------+
```

The countdown progresses as follows:

```
5 -> 4 -> 3 -> 2 -> 1
```

The countdown itself serves as the five-second continuous confirmation period.

The system must not introduce an unnecessary additional five-second delay.

Example:

| Time | Distance | Action |
| ----- | ----- | ----- |
| Second 1 | 16 cm | Continue countdown |
| Second 2 | 16 cm | Continue countdown |
| Second 3 | 15 cm | Continue countdown |
| Second 4 | 16 cm | Continue countdown |
| Second 5 | 16 cm | Begin closing |

If the distance becomes less than or equal to 8 cm during the countdown:

* Cancel the countdown.  
* Reset the confirmation timer.  
* Keep the locker open.  
* Continue monitoring.

If an ultrasonic reading becomes invalid:

* Cancel the countdown.  
* Reset the confirmation timer.  
* Do not interpret the invalid reading as parcel removal.

## **9.8 Step 8: Close the Locker Door**

When the distance remains continuously greater than 8 cm for five seconds, the ESP32 begins the closing operation.

The servo moves smoothly from 100 degrees back to 0 degrees.

```
Open Position                    Closed Position

     100° ----------------------------> 0°
```

The TFT displays:

```
CLOSING LOCKER 01

Please keep clear.
```

The ESP32 continues monitoring relevant sensor conditions during the closing operation.

If the parcel reappears or the measurement becomes invalid, the firmware should interrupt automatic closure and enter an appropriate recovery state.

The ultrasonic sensor is only a parcel presence sensor. It cannot guarantee that a person's hand is outside the closing path.

## **9.9 Step 9: Complete the Collection Transaction**

After the servo completes its commanded closing movement and the sensor reconfirms parcel absence, the ESP32 updates the locker and parcel records.

| Field | Before Collection | After Collection |
| ----- | ----- | ----- |
| Locker Status | Occupied | Vacant |
| Parcel Owner | Law | None |
| Student ID | Bcs24020044 | None |
| Parcel Quantity | 1 | 0 |
| Servo Target Angle | 100 degrees | 0 degrees |
| Transaction Status | Pending | Completed |

The ESP32 must:

* Remove the active parcel assignment.  
* Update the locker occupancy to Vacant.  
* Update the student's parcel quantity to zero.  
* Save the updated information to non-volatile storage.  
* Generate a collection completion event.  
* Record the activity log.  
* Synchronize the information with Firebase when cloud integration is available.

The student's registered RFID identity must remain in the system.

Only the completed parcel assignment is removed.

## **9.10 Step 10: Display Successful Collection**

The TFT displays:

```
+--------------------------------------+
|                                      |
|        COLLECTION SUCCESSFUL         |
|                                      |
|          Thank you, Law!             |
|                                      |
|      Your parcel has been collected. |
|                                      |
|           Have a nice day!           |
|                                      |
+--------------------------------------+
```

The success message remains visible for five seconds.

After five seconds, the screen returns to the normal idle screen with the UTS logo.

## **9.11 Step 11: Synchronize Both Dashboards**

The collection completion event is sent to the cloud database.

```
ESP32
  |
  v
Collection Completed Event
  |
  v
Firebase Database
  |
  +-------------------+
  |                   |
  v                   v
User Dashboard    Admin Dashboard
```

Both dashboards automatically display Locker 01 as Vacant.

Law's parcel quantity becomes zero.

---

# **10\. Student Collection Exception Flows**

## **10.1 Unregistered RFID Card**

If an unregistered RFID card is scanned, the TFT displays:

```
ACCESS DENIED

Unregistered card.

Please use your student card.
```

The system must:

* Keep the servo closed.  
* Reject the access attempt.  
* Record an unauthorized access event.  
* Display the message for three seconds.  
* Return to the idle screen.

## **10.2 Registered Student Without a Parcel**

If Law scans the registered card after collecting the parcel, the TFT displays:

```
NO PARCEL FOUND

Welcome, [Full Name]

Student ID: Bcs24020044

No parcel is currently assigned to you.

Please check again later.
```

The system must:

* Recognize the student.  
* Display the student information.  
* Keep the servo closed.  
* Record the collection attempt.  
* Return to the idle screen after five seconds.

## **10.3 Collection Timeout**

If the student does not remove the parcel within 30 seconds after the locker opens, the TFT displays:

```
PLEASE COLLECT YOUR PARCEL

Locker 01 is still open.
```

The system records a collection timeout warning.

The locker remains open.

The ESP32 must not force the door closed merely because 30 seconds have passed.

The normal collection operation continues until:

* Parcel removal is confirmed.  
* A controlled recovery operation is performed.  
* An authorized administrator resolves the situation.

## **10.4 Additional RFID Scans During Collection**

If another RFID card is scanned while the current collection operation is active, the ESP32 must ignore the new scan.

The system must not:

* Start another collection operation.  
* Open or close the servo unexpectedly.  
* Replace the current student's information.  
* Interrupt the ongoing countdown.

## **10.5 Ultrasonic Sensor Failure**

If the sensor produces invalid readings, the system must not classify the locker as empty or occupied based on those readings alone.

The system should display an appropriate warning and record the issue.

Automatic closure must be suspended when the required sensor confirmation is unavailable.

## **10.6 Parcel Status Discrepancy**

Example:

* Database status: Occupied.  
* Assigned parcel owner: Law.  
* Ultrasonic sensor: Parcel absent.

The system must not automatically complete the parcel collection.

Instead, it should:

* Report a parcel status mismatch.  
* Preserve the parcel ownership record.  
* Log the discrepancy.  
* Request administrator reconciliation.

---

# **11\. Administrator Dashboard — Complete Workflow**

## **11.1 Administrator Login**

The administrator opens the Admin Login page.

```
ADMIN LOGIN

Username:
[ Law ]

Password:
[ ******** ]

[ Login ]
```

The system validates the administrator's credentials through the authentication service.

If authentication succeeds, the administrator is redirected to the Admin Dashboard.

If authentication fails, the system displays:

```
Invalid username or password.
Please try again.
```

All administrative operations must be protected by authenticated administrator permissions.

## **11.2 Administrator Dashboard Overview**

The administrator dashboard displays the complete system overview.

Example:

| Information | Initial Value |
| ----- | ----- |
| Total Locker Slots | 6 |
| Connected Physical Lockers | 1 |
| Vacant Physical Lockers | 0 |
| Occupied Physical Lockers | 1 |
| Parcels Awaiting Collection | 1 |
| Device Status | Online when connected |

The six-locker layout is displayed.

The administrator can select Locker 01 to view its information and available operations.

## **11.3 Administrator Navigation**

The Admin Dashboard should contain the following sections:

* Overview.  
* Locker Management.  
* Deposit Parcel.  
* Student Records.  
* Activity Logs.  
* Device Status.  
* Settings.  
* Logout.

## **11.4 Locker Details**

When the administrator selects Locker 01, the dashboard displays:

```
LOCKER 01

Status: Occupied

Receiver: Law

Student ID: Bcs24020044

Parcel Quantity: 1

Device Status: Online

Door Command Status: Closed

[ View Details ]

[ Open Locker ]
```

If the locker is vacant, the dashboard also provides:

```
[ Deposit Parcel ]
```

The dashboard must distinguish between confirmed completed operations and operations that are still pending.

---

# **12\. Administrator Parcel Deposit — Complete Workflow**

## **12.1 Step 1: Receive a New Parcel**

The administrator receives a parcel delivered to the university.

The administrator identifies the parcel receiver from the parcel label.

Example:

```
Parcel Receiver: Law
```

## **12.2 Step 2: Select a Vacant Locker**

The administrator opens the Admin Dashboard and selects a vacant locker.

Example:

```
LOCKER 01

Status: VACANT

[ Deposit Parcel ]

[ Open Locker ]
```

The system must verify that:

* The selected locker is physically functional.  
* The locker is vacant.  
* The locker is not currently busy.  
* The device is available for remote operations.  
* No unresolved critical error exists.

The administrator cannot assign a new parcel to an already occupied locker.

## **12.3 Step 3: Enter Receiver Information**

The administrator selects Deposit Parcel.

The dashboard displays a form.

```
DEPOSIT NEW PARCEL

Selected Locker: Locker 01

Receiver Name:
[ Law ]

Student ID:
[ Bcs24020044 ]

Parcel Quantity:
[ 1 ]

[ Cancel ] [ Confirm & Open Locker ]
```

The administrator should be able to search for the receiver using the registered student name.

The system should automatically retrieve the matching student ID.

Using a unique student ID prevents incorrect assignments when two students have the same name.

The current prototype supports one parcel per physical locker.

## **12.4 Step 4: Submit Deposit Request**

When the administrator clicks Confirm & Open Locker, the system performs the following:

1. Verify administrator authorization.  
2. Validate the receiver information.  
3. Confirm that Locker 01 is vacant.  
4. Reserve the locker for the pending deposit.  
5. Generate a unique deposit command.  
6. Send the command to the ESP32 through the cloud.  
7. Record the administrator's deposit request.  
8. Display the pending operation status.

The Admin Dashboard displays:

```
Opening Locker 01...

Waiting for device confirmation.
```

The locker must not immediately become Occupied.

The parcel has not yet been physically deposited.

## **12.5 Step 5: ESP32 Receives Deposit Command**

The ESP32 receives the authorized deposit command.

The command contains information such as:

* Command ID.  
* Device ID.  
* Locker ID.  
* Student ID.  
* Operation type.  
* Administrator identity.

The ESP32 validates the command and checks whether another operation is active.

If the command is accepted, the ESP32 acknowledges it.

Command acceptance does not mean the deposit operation has completed.

## **12.6 Step 6: Open Locker for Deposit**

The servo moves smoothly from 0 degrees to 100 degrees.

The TFT displays:

```
ADMIN MODE

LOCKER 01

PARCEL DEPOSIT

Please place the parcel inside.
```

The administrator does not need to scan an RFID card.

The Admin Dashboard updates the operation status to Depositing after receiving the appropriate device status.

## **12.7 Step 7: Administrator Places the Parcel Inside**

The administrator places the parcel inside Locker 01\.

The ultrasonic sensor detects the distance change.

Example:

```
Before deposit: 16 cm

After deposit: 5 cm
```

When the measured distance becomes less than or equal to 8 cm, the ESP32 starts the continuous five-second confirmation period.

## **12.8 Step 8: Confirm Parcel Presence**

The TFT displays the closing countdown.

```
LOCKER CLOSING

5

Please keep your hands clear.
```

The distance must remain less than or equal to 8 cm continuously for five seconds.

| Time | Distance | Action |
| ----- | ----- | ----- |
| Second 1 | 5 cm | Continue countdown |
| Second 2 | 5 cm | Continue countdown |
| Second 3 | 6 cm | Continue countdown |
| Second 4 | 5 cm | Continue countdown |
| Second 5 | 5 cm | Begin closing |

If the parcel is removed or the distance becomes greater than 8 cm before confirmation finishes, the countdown resets.

Invalid readings also reset the confirmation timer.

The locker remains open until the required condition is satisfied or the operation is safely resolved.

## **12.9 Step 9: Automatically Close Locker**

After five seconds of continuous parcel presence confirmation, the servo returns smoothly from 100 degrees to 0 degrees.

The administrator does not need to click Close Locker during the normal deposit workflow.

The ESP32 reconfirms parcel presence after completing the commanded movement.

## **12.10 Step 10: Complete Parcel Assignment**

After successful completion, the ESP32 updates the locker information.

| Field | Before Deposit | After Deposit |
| ----- | ----- | ----- |
| Locker Status | Vacant | Occupied |
| Receiver | None | Law |
| Student ID | None | Bcs24020044 |
| Parcel Quantity | 0 | 1 |
| Deposit Status | Pending | Completed |
| Servo Target Angle | 100 degrees | 0 degrees |

The system saves the parcel assignment in persistent storage.

The ESP32 sends the completed transaction to the cloud database.

## **12.11 Step 11: Display Deposit Success**

The TFT displays:

```
PARCEL DEPOSITED

LOCKER 01

Status: Occupied

Parcel assigned successfully.
```

The message remains visible for five seconds before returning to the idle screen.

The Admin Dashboard displays:

```
DEPOSIT SUCCESSFUL

Receiver: Law

Locker: Locker 01

Parcel Quantity: 1
```

The User Dashboard automatically updates the locker slot to Occupied and displays the assigned parcel information.

---

# **13\. Administrator Override — Complete Workflow**

## **13.1 Purpose**

Administrator Override allows an authorized administrator to open a physical locker without requiring a student RFID card.

This operation is intended for situations such as:

* Maintenance.  
* Locker inspection.  
* Student RFID card malfunction.  
* Incorrect parcel placement.  
* Hardware troubleshooting.  
* Manual parcel recovery.

## **13.2 Step 1: Select Locker**

The administrator selects Locker 01 from the Admin Dashboard.

The administrator can request an override whether the locker is Vacant or Occupied, provided no conflicting or unsafe operation is active.

The administrator clicks Open Locker.

## **13.3 Step 2: Enter Mandatory Reason**

The dashboard displays:

```
ADMIN OVERRIDE

Selected Locker: Locker 01

Current Status: Occupied

Reason for Opening:
[ Maintenance inspection ]

This operation will be recorded
in the activity log.

[ Cancel ] [ Confirm & Open ]
```

The reason field is mandatory.

An empty reason must prevent the command from being submitted.

## **13.4 Step 3: Send Override Command**

The backend verifies administrator authorization.

The override command is sent to the ESP32 through the cloud database or secure backend.

The command includes:

* Command ID.  
* Locker ID.  
* Administrator ID.  
* Operation type.  
* Override reason.

The system records the override request.

## **13.5 Step 4: Open Locker**

The ESP32 validates the command.

The servo moves smoothly from 0 degrees to 100 degrees.

The TFT displays:

```
ADMIN ACCESS

LOCKER 01

Authorized Access
```

The existing parcel assignment remains unchanged.

Opening a locker for maintenance must not automatically remove its parcel assignment.

## **13.6 Step 5: Complete Administrator Operation**

After completing the inspection or maintenance, the administrator ensures that the physical door area is clear and clicks Close Locker through the Admin Dashboard.

The closure request is recorded.

The ESP32 performs the commanded closing movement, subject to the implemented safety and operation-state checks.

## **13.7 Step 6: Recheck Parcel Status**

After the override operation, the ESP32 compares the detected parcel presence with the recorded occupancy.

Example A:

* Previous occupancy: Occupied.  
* Sensor confirms parcel present.  
* Final occupancy: Occupied.

Example B:

* Previous occupancy: Vacant.  
* Sensor confirms parcel absent.  
* Final occupancy: Vacant.

Example C:

* Previous occupancy: Occupied.  
* Sensor now indicates parcel absent.  
* Final status: Reconciliation Required.

If a discrepancy exists, the system must not silently delete the parcel assignment.

The administrator must explicitly resolve the discrepancy.

## **13.8 Step 7: Record Override History**

The activity log records:

* Administrator identity.  
* Locker ID.  
* Opening reason.  
* Operation timestamp.  
* Previous occupancy.  
* Operation result.  
* Closing request.  
* Any detected discrepancies.

---

# **14\. Differences Between the Three Main Operations**

| Requirement | Student Collection | Admin Deposit | Admin Override |
| ----- | ----- | ----- | ----- |
| Initiated By | Student | Administrator | Administrator |
| Trigger | RFID card | Website command | Website command |
| RFID Required | Yes | No | No |
| Initial Occupancy | Occupied | Vacant | Either |
| Servo Opening Angle | 100 degrees | 100 degrees | 100 degrees |
| Automatic Closing | Yes | Yes | No |
| Closing Condition | Distance greater than 8 cm for 5 seconds | Distance less than or equal to 8 cm for 5 seconds | Authorized manual closing request |
| Mandatory Override Reason | No | No | Yes |
| Final Occupancy | Vacant | Occupied | Depends on confirmed status |
| Activity Log | Required | Required | Required |
| Cloud Synchronization | Required when connected | Required | Required |

The three workflows use the same ESP32 hardware but operate under different system states and conditions.

---

# **15\. ESP32 Hardware Logic**

## **15.1 RFID Reader**

The RFID reader acts as the student authentication input device.

Its responsibilities include:

* Detecting RFID cards.  
* Reading card UIDs.  
* Matching UIDs with registered students.  
* Rejecting unauthorized cards.  
* Preventing repeated scanning.  
* Ignoring conflicting scans during active operations.

The existing registered RFID UID must be preserved.

UID-based authentication is acceptable for the university prototype but is not equivalent to secure production-grade smart-card authentication.

## **15.2 TFT Display**

The TFT acts as the main physical user interface.

Required display screens include:

| Screen | Purpose |
| ----- | ----- |
| Initialization | Display startup status |
| Idle | Display UTS logo and scanning instructions |
| Verifying Card | Show authentication progress |
| Access Granted | Display student information |
| Waiting for Collection | Instruct student to remove parcel |
| Closing Countdown | Display countdown from 5 to 1 |
| Closing | Display door closing status |
| Collection Successful | Confirm successful collection |
| Access Denied | Reject unregistered RFID cards |
| No Parcel Found | Inform registered students without parcels |
| Collection Timeout | Remind student after 30 seconds |
| Admin Deposit | Instruct administrator to deposit parcel |
| Deposit Successful | Confirm parcel assignment |
| Admin Override | Display authorized administrator operation |
| System Error | Display hardware or operation errors |

All screens should use landscape orientation, English text and a consistent professional visual style.

## **15.3 Servo Motor**

The servo motor controls the physical locker door.

Configuration:

```
Closed Angle: 0 degrees

Open Angle: 100 degrees

Movement: Smooth incremental movement
```

The ESP32 should avoid repeated and conflicting servo commands.

Servo movement must not unnecessarily block RFID monitoring, serial communication or sensor measurement.

The prototype does not contain a separate door-position sensor.

Therefore, the system can only report that the servo reached its commanded position. It cannot independently verify the actual physical door position.

## **15.4 Ultrasonic Sensor**

The ultrasonic sensor detects whether a parcel is present.

Configuration:

```
Parcel Detection Threshold: 8 cm

Confirmation Period: 5 seconds

Collection Reminder: 30 seconds
```

Parcel presence:

```
Distance <= 8 cm
```

Parcel absence:

```
Distance > 8 cm
```

The firmware should use suitable filtering and continuous valid measurements to reduce false detections.

A single invalid measurement or missing echo must not be interpreted as parcel absence.

The actual locker dimensions, sensor placement and parcel sizes must be tested to ensure the 8 cm threshold works reliably.

## **15.5 ESP32 Non-Volatile Storage**

The ESP32 must use persistent storage, such as Preferences or NVS where supported.

The local storage contains:

* Registered student information.  
* RFID UID.  
* Locker occupancy.  
* Parcel assignment.  
* Parcel quantity.  
* Pending transaction information.  
* Recent important activity events.  
* Configuration values.  
* Recovery information.

The stored information must remain available after the ESP32 restarts.

---

# **16\. Complete System State Flow**

## **16.1 Student Collection State Flow**

```
SYSTEM IDLE
     |
     v
RFID CARD SCANNED
     |
     v
VERIFY STUDENT
     |
     +---- Invalid Card ----> ACCESS DENIED
     |                              |
     |                              v
     |                             IDLE
     |
     +---- No Parcel -------> NO PARCEL FOUND
     |                              |
     |                              v
     |                             IDLE
     |
     v
ACCESS GRANTED
     |
     v
OPENING LOCKER
     |
     v
COLLECTION WAITING
     |
     v
PARCEL ABSENT (> 8 cm)
     |
     v
FIVE-SECOND CONFIRMATION
     |
     +---- Parcel Detected Again
     |              |
     |              v
     |      COLLECTION WAITING
     |
     v
CLOSING LOCKER
     |
     v
VERIFY FINAL PARCEL ABSENCE
     |
     v
UPDATE STATUS TO VACANT
     |
     v
SAVE AND SYNCHRONIZE DATA
     |
     v
COLLECTION SUCCESSFUL
     |
     v
IDLE
```

## **16.2 Administrator Deposit State Flow**

```
ADMIN LOGIN
     |
     v
SELECT VACANT LOCKER
     |
     v
ENTER RECEIVER INFORMATION
     |
     v
CONFIRM AND OPEN
     |
     v
SEND CLOUD COMMAND
     |
     v
ESP32 VALIDATES COMMAND
     |
     v
OPENING LOCKER
     |
     v
WAITING FOR PARCEL
     |
     v
PARCEL PRESENT (<= 8 cm)
     |
     v
FIVE-SECOND CONFIRMATION
     |
     +---- Parcel Removed Again
     |              |
     |              v
     |       WAITING FOR PARCEL
     |
     v
CLOSING LOCKER
     |
     v
VERIFY FINAL PARCEL PRESENCE
     |
     v
UPDATE STATUS TO OCCUPIED
     |
     v
SAVE PARCEL ASSIGNMENT
     |
     v
SYNCHRONIZE BOTH DASHBOARDS
     |
     v
DEPOSIT SUCCESSFUL
     |
     v
IDLE
```

## **16.3 Administrator Override State Flow**

```
ADMIN LOGIN
     |
     v
SELECT LOCKER
     |
     v
CLICK OPEN LOCKER
     |
     v
ENTER MANDATORY REASON
     |
     v
VALIDATE ADMIN AUTHORIZATION
     |
     v
SEND OVERRIDE COMMAND
     |
     v
ESP32 OPENS LOCKER
     |
     v
ADMIN OVERRIDE ACTIVE
     |
     v
ADMIN COMPLETES OPERATION
     |
     v
ADMIN REQUESTS CLOSURE
     |
     v
ESP32 CLOSES LOCKER
     |
     v
CHECK PARCEL CONSISTENCY
     |
     +---- Discrepancy Detected
     |              |
     |              v
     |     RECONCILIATION REQUIRED
     |
     v
SAVE ACTIVITY LOG
     |
     v
SYNCHRONIZE STATUS
     |
     v
IDLE
```

---

# **17\. Locker Status Management**

The system must separate locker occupancy, operational state and door command state.

## **17.1 Occupancy Status**

* VACANT: No active parcel assignment.  
* OCCUPIED: A parcel is assigned to the locker.  
* UNKNOWN: The physical or recorded occupancy cannot currently be determined.

## **17.2 Operational State**

Possible operational states include:

```
BOOTING
INITIALIZING
IDLE
VERIFYING_CARD
ACCESS_DENIED
NO_PARCEL
COLLECTION_OPENING
COLLECTION_WAITING
COLLECTION_CONFIRMING
COLLECTION_CLOSING
COLLECTION_COMPLETED
DEPOSIT_OPENING
DEPOSIT_WAITING
DEPOSIT_CONFIRMING
DEPOSIT_CLOSING
DEPOSIT_COMPLETED
ADMIN_OVERRIDE_OPENING
ADMIN_OVERRIDE_ACTIVE
ADMIN_OVERRIDE_CLOSING
RECOVERY_REQUIRED
ERROR
```

## **17.3 Door Command State**

Possible door command states include:

```
CLOSED_COMMANDED
OPENING
OPEN_COMMANDED
CLOSING
UNKNOWN
```

These three categories must remain separate.

For example, a locker can be Occupied while its door is open during student collection.

A locker can also be Vacant while its door is open during administrator deposit.

Opening a door alone must never determine the final occupancy status.

---

# **18\. Firebase Cloud Database Structure**

The cloud database should contain the following main collections or data sections:

```
Firebase Database
|
+-- students
|
+-- administrators
|
+-- lockers
|
+-- parcels
|
+-- devices
|
+-- commands
|
+-- activity_logs
|
+-- system_settings
```

## **18.1 Student Records**

Example:

```
{
  "student_id": "Bcs24020044",
  "student_name": "Law",
  "registered": true,
  "active_parcel_count": 1,
  "assigned_lockers": [1]
}
```

RFID credentials must be stored in a protected data section that is not accessible through the public dashboard.

## **18.2 Locker Records**

Example:

```
{
  "locker_id": 1,
  "locker_name": "Locker 01",
  "physical_locker": true,
  "occupancy_status": "OCCUPIED",
  "operation_state": "IDLE",
  "receiver_name": "Law",
  "student_id": "Bcs24020044",
  "parcel_count": 1,
  "door_command_state": "CLOSED_COMMANDED",
  "physical_door_verified": false,
  "servo_target_angle": 0,
  "distance_cm": 5.4,
  "distance_valid": true,
  "parcel_detected": true
}
```

## **18.3 Device Records**

Example:

```
{
  "device_id": "uts-locker-esp32-01",
  "device_type": "ESP32",
  "connected_locker": 1,
  "online": true,
  "firmware_version": "1.0.0",
  "operation_state": "IDLE"
}
```

Device online status should be determined using a heartbeat or last-seen mechanism.

## **18.4 Parcel Records**

Example:

```
{
  "parcel_id": "PARCEL001",
  "student_id": "Bcs24020044",
  "receiver_name": "Law",
  "locker_id": 1,
  "status": "AWAITING_COLLECTION",
  "quantity": 1
}
```

The parcel history can retain completed transactions while removing them from the student's active parcel assignments.

## **18.5 Command Records**

Example administrator deposit command:

```
{
  "command_id": "CMD001",
  "device_id": "uts-locker-esp32-01",
  "command_type": "DEPOSIT",
  "locker_id": 1,
  "student_id": "Bcs24020044",
  "actor_type": "ADMIN",
  "actor_id": "Law",
  "status": "PENDING"
}
```

Example administrator override command:

```
{
  "command_id": "CMD002",
  "device_id": "uts-locker-esp32-01",
  "command_type": "ADMIN_OPEN",
  "locker_id": 1,
  "actor_type": "ADMIN",
  "actor_id": "Law",
  "reason": "Maintenance inspection",
  "status": "PENDING"
}
```

These are illustrative data structures, not actual live database records.

---

# **19\. Cloud Command Execution Flow**

Every remote operation must follow a structured command lifecycle.

```
Administrator Requests Operation
              |
              v
Backend Validates Authorization
              |
              v
Command Created
              |
              v
PENDING
              |
              v
ESP32 Receives Command
              |
              v
ACCEPTED
              |
              v
IN_PROGRESS
              |
              v
ESP32 Executes Hardware Operation
              |
              +------ Failed ------> FAILED
              |
              v
COMPLETED
              |
              v
Database Updated
              |
              v
Dashboards Synchronized
```

Recommended command statuses:

| Status | Meaning |
| ----- | ----- |
| Pending | Command created but not processed |
| Accepted | ESP32 has accepted the command |
| In Progress | Hardware operation is ongoing |
| Completed | Operation finished successfully |
| Failed | Operation encountered an error |
| Rejected | Command did not pass validation |
| Expired | Command is no longer valid |
| Cancelled | Pending command was cancelled |

A unique command ID must be used to prevent duplicate command execution.

Expired or outdated remote opening commands must not be executed automatically after the ESP32 reconnects.

A successful command submission must not be presented as a successful physical operation until the ESP32 provides the relevant completion event.

---

# **20\. Real-Time Synchronization**

Both dashboards must share the same authoritative cloud records.

## **20.1 Student Collection Synchronization**

```
Student scans RFID card
          |
          v
ESP32 verifies student
          |
          v
Student collects parcel
          |
          v
ESP32 completes collection
          |
          v
ESP32 saves local records
          |
          v
Firebase receives completion event
          |
          +-------------------+
          |                   |
          v                   v
User Dashboard         Admin Dashboard
Locker Vacant          Locker Vacant
Parcel Count 0         Activity Recorded
```

## **20.2 Administrator Deposit Synchronization**

```
Administrator assigns parcel
          |
          v
Firebase creates deposit command
          |
          v
ESP32 opens locker
          |
          v
Administrator deposits parcel
          |
          v
ESP32 confirms parcel presence
          |
          v
ESP32 closes locker
          |
          v
Firebase receives completion event
          |
          +-------------------+
          |                   |
          v                   v
User Dashboard         Admin Dashboard
Parcel Available       Locker Occupied
Locker 01              Receiver Assigned
```

Both dashboards must update automatically without requiring manual refresh during normal connected operation.

---

# **21\. Activity Logging System**

The system must record all important administrative, student and hardware operations.

Required activity categories include:

* System initialization.  
* Device connected.  
* Device disconnected.  
* RFID card scanned.  
* Student authenticated.  
* Access denied.  
* No parcel found.  
* Student collection started.  
* Locker opening commanded.  
* Servo opening movement completed.  
* Parcel detected.  
* Parcel removed.  
* Collection countdown started.  
* Collection countdown cancelled.  
* Collection timeout.  
* Locker closing commanded.  
* Servo closing movement completed.  
* Collection completed.  
* Administrator login.  
* Administrator deposit requested.  
* Deposit completed.  
* Administrator override requested.  
* Administrator override reason.  
* Administrator closure requested.  
* Sensor error.  
* Parcel status discrepancy.  
* Recovery operation.  
* Unsupported locker operation.  
* System error.

Example activity log:

| Time | Actor | Activity | Locker | Details |
| ----- | ----- | ----- | ----- | ----- |
| 09:00 | System | Device Online | 01 | ESP32 connected |
| 09:05 | Law (Admin) | Deposit Requested | 01 | Receiver: Law |
| 09:05 | ESP32 | Opening Completed | 01 | Deposit mode |
| 09:06 | ESP32 | Parcel Detected | 01 | Distance: 5 cm |
| 09:06 | ESP32 | Deposit Completed | 01 | Occupied |
| 10:30 | Law (Student) | RFID Verified | 01 | Access granted |
| 10:30 | ESP32 | Opening Completed | 01 | Collection mode |
| 10:31 | ESP32 | Parcel Removed | 01 | Distance: 16 cm |
| 10:31 | ESP32 | Collection Completed | 01 | Vacant |
| 11:00 | Law (Admin) | Admin Override | 01 | Maintenance inspection |
| 11:05 | Law (Admin) | Close Requested | 01 | Inspection completed |

The Admin Dashboard should allow filtering by:

* Date.  
* Student name.  
* Locker number.  
* Activity type.  
* Administrator.  
* Operation status.

The example timestamps are illustrative.

Before cloud integration, the ESP32 can record uptime, boot identifiers and event sequence numbers.

After cloud integration, synchronized timestamps or server-generated timestamps should be used.

Passwords and raw RFID credentials must not appear in normal activity logs.

---

# **22\. Offline Operation and Local Cache**

The future Firebase cloud database will serve as the primary shared database.

The ESP32 will maintain a local cache of relevant information.

The local cache should contain:

* Registered student identity.  
* Authorized RFID information.  
* Current parcel assignment.  
* Locker occupancy.  
* Configuration.  
* Recent activity events.  
* Pending synchronization records.

## **22.1 Internet Connection Lost**

If the ESP32 loses its internet connection:

* Remote administrator commands become unavailable.  
* The dashboard displays Device Offline.  
* The dashboard must not pretend that remote commands have completed.  
* Pending hardware operation results are retained locally.  
* The device may continue an already authorized local operation where appropriate.  
* New offline student access must depend on a defined local-cache validity policy.  
* Stale or conflicting assignments must not grant unauthorized access.

The exact offline authorization validity period should be defined during cloud integration.

## **22.2 Internet Connection Restored**

When the connection is restored:

1. Reauthenticate the device.  
2. Retrieve the current cloud records.  
3. Validate the local cache.  
4. Upload pending completed transactions.  
5. Synchronize activity logs.  
6. Resolve record conflicts.  
7. Update device online status.  
8. Reject expired or duplicate commands.  
9. Resume normal connected operation.

Previously completed parcel transactions must not be duplicated.

---

# **23\. Persistent Storage and Power Failure Recovery**

The ESP32 must retain important system information after restarting.

Example:

Before restart:

```
Locker 01: VACANT

Law's Parcel Quantity: 0
```

After restart:

```
Locker 01: VACANT

Law's Parcel Quantity: 0
```

The firmware must not automatically restore Law's initial parcel assignment after every restart.

Initial demonstration records are created only when valid persistent data does not already exist.

If the system loses power during an active operation, the ESP32 must:

* Detect the interrupted transaction.  
* Preserve the previous assignment information.  
* Enter a recovery-required state.  
* Report the last known operation.  
* Retrieve the current sensor reading.  
* Avoid blindly moving the servo.  
* Require an appropriate recovery procedure.

The system must not automatically claim that the physical door is closed after an interrupted operation.

An explicit demo reset command may restore the initial demonstration data.

---

# **24\. Communication Between ESP32 and Website**

## **24.1 Phase 1: Local Communication**

During initial firmware development, the ESP32 communicates with the developer's computer through USB serial communication.

```
VS Code
   |
Serial Monitor
   |
USB COM Port
   |
ESP32
```

The actual COM port and baud rate must be identified from the existing project and connected hardware.

A default baud rate of 115200 may be used if no existing reliable configuration is available.

The Serial Monitor allows the developer to simulate future administrator operations.

## **24.2 Phase 2: Cloud Communication**

After the website and Firebase integration are implemented, the architecture becomes:

```
User Dashboard / Admin Dashboard
               |
         Hosted Website
               |
       Firebase / Backend
               |
        Wi-Fi and HTTPS
               |
             ESP32
```

The ESP32 communicates with the cloud through Wi-Fi.

HTTPS normally uses remote port 443\.

The website does not directly connect to the ESP32's USB COM port.

The system does not require exposing a public inbound HTTP server on the ESP32 or configuring router port forwarding.

The device must use an appropriate authentication mechanism and secure communication.

Administrative privileges must be validated by the backend rather than trusting a client-provided administrator name.

---

# **25\. Local Administrator Simulation**

Before developing the actual website, the administrator functionality must be simulated using VS Code Serial Monitor commands.

Recommended commands:

| Command | Function |
| ----- | ----- |
| HELP | Display available commands |
| STATUS | Display system and locker status |
| LIST\_STUDENTS | Display registered student information |
| SCAN\_UID | Read an RFID UID for diagnostics |
| DISTANCE | Display ultrasonic distance |
| MONITOR\_DISTANCE ON | Enable continuous distance monitoring |
| MONITOR\_DISTANCE OFF | Disable continuous distance monitoring |
| DEPOSIT 1 Bcs24020044 | Start parcel deposit |
| OPEN 1 Maintenance inspection | Start administrator override |
| CLOSE 1 | Request locker closure |
| LOGS | Display recent activity logs |
| RECONCILE 1 | Start controlled status reconciliation |
| RECOVER 1 | Start recovery procedure |
| TEST\_RFID | Test RFID functionality |
| TEST\_TFT | Test TFT screens |
| TEST\_ULTRASONIC | Test ultrasonic sensor |
| TEST\_SERVO | Perform supervised servo test |
| TEST\_ALL | Run available diagnostic checks |
| RESET\_DEMO CONFIRM | Restore initial demonstration records |
| VERSION | Display firmware version |
| INFO | Display hardware configuration |

Example parcel deposit:

```
DEPOSIT 1 Bcs24020044
```

Expected behavior:

1. Validate the student.  
2. Validate the selected locker.  
3. Reserve the vacant locker.  
4. Open the servo to 100 degrees.  
5. Display the administrator deposit screen.  
6. Wait for parcel placement.  
7. Detect a distance less than or equal to 8 cm.  
8. Confirm the condition for five continuous seconds.  
9. Close the servo to 0 degrees.  
10. Assign the parcel to Law.  
11. Update occupancy to Occupied.  
12. Save persistent data.  
13. Generate an activity event.

Example administrator override:

```
OPEN 1 Maintenance inspection
```

Expected behavior:

1. Validate the locker.  
2. Validate the mandatory reason.  
3. Record the override request.  
4. Open the servo.  
5. Display the administrator access screen.  
6. Wait for the administrator's closure request.

Closure command:

```
CLOSE 1
```

The local serial command handlers should later be reused by the Firebase communication layer without rewriting the core hardware logic.

---

# **26\. Security Requirements**

The system must implement the following security principles:

1. Only registered RFID cards may initiate student collection.  
2. Students may only open lockers assigned to their identities.  
3. The public User Dashboard cannot open physical lockers.  
4. Administrator operations require administrator authentication.  
5. Administrator override requires a mandatory reason.  
6. Administrative activities must be recorded.  
7. Unsupported lockers cannot execute hardware commands.  
8. Duplicate commands must not execute multiple times.  
9. Expired commands must not execute after reconnection.  
10. Invalid commands must be rejected.  
11. Administrator passwords must not be stored in ESP32 firmware.  
12. Cloud credentials must not be publicly exposed.  
13. Raw RFID UIDs must not be displayed publicly.  
14. Database security rules must restrict unauthorized writes.  
15. Student information must be appropriately protected.  
16. The ESP32 must not expose unauthenticated remote servo-control endpoints.

---

# **27\. Hardware Safety and Technical Limitations**

## **27.1 Power Supply**

All components are currently connected to the ESP32 setup.

The existing wiring and GPIO configuration should be inspected before changing anything.

The servo must not be powered directly from a GPIO pin or an unsuitable 3.3V supply.

The power supply must provide sufficient current for servo operation.

If servo movement causes brownouts or ESP32 resets, the power supply configuration must be improved.

## **27.2 Ultrasonic Sensor Voltage**

If the ultrasonic sensor uses a 5V ECHO output, the signal must be reduced to a safe voltage using an appropriate voltage divider or level shifter before reaching the ESP32 GPIO.

## **27.3 Door Position Limitation**

The prototype does not contain a separate door-position sensor.

The firmware can report the commanded servo position but cannot independently confirm that the physical door is fully open or closed.

## **27.4 Obstruction Detection Limitation**

The ultrasonic sensor is used to detect parcel presence.

It is not a dedicated obstruction or hand-safety sensor.

The five-second countdown reduces the risk of immediate closure but does not guarantee that the closing path is clear.

The current prototype must be tested under supervision.

A future production version should consider adding:

* A magnetic reed switch or limit switch.  
* A dedicated obstruction detection sensor.  
* An emergency stop or safe release mechanism.  
* Improved servo power management.

## **27.5 RFID Limitation**

The existing RFID card UID matching method is suitable for demonstration purposes.

A real university deployment should use a stronger authentication method appropriate for the university's student card technology.

---

# **28\. Complete End-to-End Demonstration Scenario**

The following scenario demonstrates a complete operational cycle.

## **Stage 1: Initial System**

* ESP32 is powered on.  
* TFT displays the UTS logo.  
* Locker 01 contains a parcel.  
* Law is the registered parcel receiver.  
* Locker 01 is Occupied.  
* Law has one parcel.  
* Both dashboards display the same information.

## **Stage 2: Student Checks Dashboard**

* Law opens the User Dashboard.  
* Law searches for their name.  
* The dashboard displays one available parcel.  
* The assigned location is Locker 01\.

## **Stage 3: Student Collects Parcel**

* Law approaches Locker 01\.  
* Law scans the registered RFID card.  
* ESP32 validates the card.  
* TFT displays student name and student ID.  
* TFT displays Locker 01\.  
* Servo moves to 100 degrees.  
* Law removes the parcel.  
* Ultrasonic distance becomes greater than 8 cm.  
* The five-second countdown begins.  
* Servo returns to 0 degrees.  
* Locker status becomes Vacant.  
* Parcel quantity becomes zero.  
* TFT displays Collection Successful.  
* Both dashboards update automatically.  
* The collection event appears in the activity log.

## **Stage 4: Student Checks Again**

* Law searches for their name again.  
* The User Dashboard displays No Parcel Found.  
* Law scans the registered card again.  
* TFT displays the student information and No Parcel Found.  
* Servo remains closed.

## **Stage 5: Administrator Deposits a New Parcel**

* The administrator receives another parcel for Law.  
* The administrator logs into the Admin Dashboard.  
* The administrator selects vacant Locker 01\.  
* The administrator enters the receiver's name.  
* The system retrieves the registered student ID.  
* The administrator clicks Confirm & Open Locker.  
* ESP32 receives the authorized command.  
* Servo moves to 100 degrees.  
* Administrator places the parcel inside.  
* Ultrasonic distance becomes less than or equal to 8 cm.  
* The five-second countdown begins.  
* Servo returns to 0 degrees.  
* Locker 01 becomes Occupied.  
* Law's parcel quantity becomes one.  
* Both dashboards update.  
* The deposit activity is recorded.

## **Stage 6: Administrator Performs Override**

* The administrator selects occupied Locker 01\.  
* The administrator clicks Open Locker.  
* The administrator enters Maintenance inspection as the reason.  
* ESP32 receives the override command.  
* Servo moves to 100 degrees.  
* Administrator inspects the locker.  
* Administrator requests closure.  
* Servo returns to 0 degrees.  
* The parcel assignment remains unchanged if parcel presence is consistent.  
* The override reason and operation results are recorded.

## **Stage 7: Final System Status**

```
Physical Locker: Locker 01

Occupancy: Occupied

Parcel Receiver: Law

Student ID: Bcs24020044

Parcel Quantity: 1

Servo Target Angle: 0 degrees

Operation State: IDLE
```

The system is ready for the next student collection.

---

# **29\. Development Phases**

## **Phase 1: Complete ESP32 Firmware**

Implement:

* Existing hardware inspection.  
* RFID authentication.  
* TFT landscape orientation.  
* Actual UTS logo rendering.  
* All required TFT screens.  
* Student collection workflow.  
* Servo movement.  
* Ultrasonic parcel detection.  
* Five-second countdown.  
* Thirty-second collection reminder.  
* Administrator deposit simulation.  
* Administrator override simulation.  
* Persistent local storage.  
* Activity logging.  
* Serial Monitor command interface.  
* Error handling.  
* Recovery procedures.  
* Hardware integration testing.

The ESP32 must function independently without requiring Firebase or the website during Phase 1\.

## **Phase 2: Cloud Integration**

Implement:

* Firebase database.  
* Administrator authentication.  
* ESP32 network communication.  
* Secure device authentication.  
* Remote command processing.  
* Command acknowledgements.  
* Completion events.  
* Real-time database synchronization.  
* Device heartbeat.  
* Local cache synchronization.  
* Offline operation policies.  
* Cloud activity logging.

## **Phase 3: Website Development**

Implement:

* User Dashboard.  
* Administrator Dashboard.  
* Six-locker layout.  
* Parcel search.  
* Parcel availability pop-up.  
* Administrator login.  
* Locker management.  
* Parcel deposit interface.  
* Remote opening interface.  
* Administrator override interface.  
* Mandatory override reason.  
* Activity logs.  
* Student records.  
* Device monitoring.  
* Responsive mobile and desktop design.

## **Phase 4: Cloud Deployment**

Implement:

* Website deployment through Vercel or another suitable hosting provider.  
* Firebase security rules.  
* HTTPS communication.  
* Environment variable configuration.  
* Secure backend operations.  
* Public website accessibility.  
* Remote ESP32 communication.  
* Real-time dashboard synchronization.

The project should aim to remain within suitable free-tier hosting and database quotas where possible.

## **Phase 5: Complete Integration and Testing**

Test:

* Student dashboard parcel search.  
* Registered RFID authentication.  
* Unregistered RFID rejection.  
* Student collection.  
* Administrator parcel deposit.  
* Administrator override.  
* Mandatory override reasons.  
* Servo movement.  
* Ultrasonic detection.  
* Countdown cancellation.  
* Persistent storage.  
* Cloud synchronization.  
* Device disconnection.  
* Device reconnection.  
* Duplicate commands.  
* Expired commands.  
* Power failure recovery.  
* Activity logging.  
* Unsupported locker rejection.  
* Mobile and desktop website responsiveness.

---

# **30\. Final Expected System Outcome**

The completed system must provide an integrated Smart Parcel Locker solution in which:

1. Students can check parcel availability through an online dashboard.  
2. Students can search their names and identify the quantity and locations of their parcels.  
3. Only registered students with authorized parcel assignments can open the physical locker using RFID cards.  
4. The TFT displays the UTS logo, student information, assigned locker number, instructions, countdowns and operation results.  
5. The servo automatically opens and closes the locker according to the relevant operation.  
6. The ultrasonic sensor detects parcel presence and removal using a standardized 8 cm threshold.  
7. Parcel presence or removal must be continuously confirmed for five seconds before automatic closure.  
8. Administrators can deposit parcels and manage lockers remotely without scanning RFID cards.  
9. Administrators can perform authorized overrides with mandatory recorded reasons.  
10. Both dashboards automatically receive synchronized locker and parcel information.  
11. Important student, administrator and hardware activities are recorded.  
12. The ESP32 retains important information after restarting.  
13. The system handles errors, conflicting operations and interrupted transactions appropriately.  
14. The website displays six lockers while only Locker 01 executes physical hardware operations.  
15. The system is designed for future expansion to multiple physical lockers.  
16. The website is hosted in the cloud and remains accessible independently of the developer's computer.  
17. The ESP32 firmware is modular and can operate locally during the initial development phase.

The final project demonstrates the integration of embedded systems, IoT communication, cloud computing, web development, database management, authentication, sensor processing, actuator control and real-time system synchronization.

# **UTS SMART PARCEL LOCKER SYSTEM**

## **Complete System Requirements, Architecture and Operational Workflow**

---

# **1\. Project Overview**

The UTS Smart Parcel Locker System is an Internet of Things (IoT)-based parcel management system integrated with cloud computing. It is designed to provide students with a convenient, automated and secure method of collecting parcels at the University of Technology Sarawak (UTS).

Students can use an online dashboard to check whether they have any parcels waiting for collection. If a parcel is available, the dashboard will display the parcel quantity and assigned locker location. Students can then proceed to the physical locker and scan their registered student RFID card to collect their parcels.

Administrators can manage the entire parcel locker system through an online administrator dashboard, including assigning parcels, remotely opening lockers, monitoring locker occupancy and reviewing activity logs.

The ESP32 microcontroller controls the physical locker hardware and communicates with the cloud database to ensure that both dashboards display synchronized information.

---

# **2\. System Components**

The complete system consists of four main components.

## **2.1 User Dashboard**

The User Dashboard allows students to:

* View the locker layout.  
* View locker availability.  
* Search for parcels using their names.  
* Check their assigned parcel quantity.  
* Identify their assigned locker locations.  
* Receive parcel availability messages.  
* View automatically updated parcel information.

Students cannot remotely open lockers through the User Dashboard.

## **2.2 Administrator Dashboard**

The Administrator Dashboard allows authorized administrators to:

* Log in to the management system.  
* View the complete locker layout.  
* Monitor locker occupancy.  
* Assign parcels to students.  
* Select vacant lockers.  
* Remotely open lockers.  
* Perform administrator overrides.  
* Provide reasons for override operations.  
* Manage registered student information.  
* View activity logs.  
* Monitor ESP32 connectivity.  
* Monitor hardware and operation status.  
* Resolve locker status discrepancies.

Administrators do not need to scan RFID cards to perform authorized administrative operations.

## **2.3 ESP32 Embedded System**

The ESP32 is responsible for:

* Reading RFID cards.  
* Validating registered student identities.  
* Checking parcel assignments.  
* Displaying information on the TFT screen.  
* Controlling the servo motor.  
* Measuring distances using the ultrasonic sensor.  
* Detecting parcel presence and removal.  
* Managing automatic door opening and closing.  
* Managing countdowns and timeout reminders.  
* Receiving administrator commands.  
* Maintaining local persistent storage.  
* Generating activity records.  
* Synchronizing with the cloud database.

## **2.4 Cloud Computing System**

The cloud system is responsible for:

* Storing student information.  
* Storing parcel assignments.  
* Storing locker information.  
* Managing administrator authentication.  
* Storing activity logs.  
* Receiving hardware status updates.  
* Sending authorized commands to the ESP32.  
* Synchronizing both dashboards.  
* Providing remote website accessibility.

Recommended cloud technologies:

* Firebase Realtime Database.  
* Firebase Authentication.  
* Vercel hosting.  
* Secure backend functions where required.  
* HTTPS communication.

Alternative technologies may be considered if they better satisfy the project requirements.

---

# **3\. Overall System Architecture**

The system architecture is organized as follows:

```
Student                         Administrator
   |                                  |
   v                                  v
User Dashboard                 Admin Dashboard
   |                                  |
   +----------------+-----------------+
                    |
              Hosted Website
                 Vercel
                    |
                    v
          Firebase Cloud Database
           and Secure Backend
                    |
              Wi-Fi / HTTPS
                    |
                    v
                  ESP32
                    |
      +-------------+-------------+
      |             |             |
      v             v             v
 RFID Reader     TFT Screen    Servo Motor
                    |
                    v
             Ultrasonic Sensor
```

Both dashboards belong to the same website and share the same cloud database.

The ESP32 communicates with the cloud through Wi-Fi and HTTPS.

The website does not depend on the developer's computer remaining switched on after deployment.

However, the ESP32 must remain powered, and an internet connection is required for real-time cloud communication and remote administrator operations.

---

# **4\. Prototype Configuration**

## **4.1 Physical Locker Configuration**

The current prototype contains only one physical locker.

Physical Locker ID: 1

Display Name: Locker 01

The physical locker contains:

* One ESP32 microcontroller.  
* One TFT display.  
* One RFID reader.  
* One ultrasonic sensor.  
* One servo motor.  
* One physical locker door.

The existing component models, GPIO assignments, libraries and wiring configurations must be preserved unless a technical issue requires modification.

## **4.2 Dashboard Locker Configuration**

The website will display six locker slots to demonstrate the future scalability of the system.

| Locker | Type | Hardware Functionality |
| ----- | ----- | ----- |
| Locker 01 | Physical Locker | Fully functional |
| Locker 02 | Demonstration Placeholder | Non-functional |
| Locker 03 | Demonstration Placeholder | Non-functional |
| Locker 04 | Demonstration Placeholder | Non-functional |
| Locker 05 | Demonstration Placeholder | Non-functional |
| Locker 06 | Demonstration Placeholder | Non-functional |

Only Locker 01 is physically connected to the ESP32.

Lockers 02 to 06 must not execute actual hardware operations or generate false successful hardware confirmations.

The system architecture should support the future addition of more physical lockers.

---

# **5\. Initial System Data**

## **5.1 Registered Student**

The prototype contains only one registered student.

Student information:

* Student Name: Law.  
* Full Name: Use the exact registered name in the existing ESP32 project.  
* Student ID: Bcs24020044.  
* RFID UID: Use the existing registered RFID card UID.  
* Account Type: Student.  
* Initial Parcel Quantity: 1\.  
* Assigned Locker: Locker 01\.

The existing registered RFID UID must not be replaced with a randomly generated UID.

The previously included student, Evonne Tiong, is no longer required in the prototype.

The RFID test card represents Law's registered student card.

## **5.2 Administrator Account**

Prototype administrator information:

* Username: Law.  
* Password: 1234\.  
* Account Type: Administrator.  
* RFID Required: No.

The administrator and student are separate roles, even though both use the name Law.

The administrator account must be authenticated through the future website.

The prototype password must not be used as an ESP32 network credential or hardcoded into production firmware. A stronger password must be used for an actual deployment.

## **5.3 Initial Locker Information**

The initial locker record is:

| Field | Initial Value |
| ----- | ----- |
| Locker ID | 1 |
| Locker Name | Locker 01 |
| Occupancy Status | Occupied |
| Parcel Owner | Law |
| Student ID | Bcs24020044 |
| Parcel Quantity | 1 |
| Servo Angle | 0 degrees |
| Door Command Status | Closed |
| Expected Parcel Presence | Present |
| Expected Sensor Distance | Less than or equal to 8 cm |

A physical parcel must be placed inside Locker 01 before the initial collection demonstration.

If the stored locker status indicates Occupied but the ultrasonic sensor detects no parcel, the system must report a status discrepancy rather than automatically completing a collection.

---

# **6\. User Dashboard — Complete Workflow**

## **6.1 Step 1: Open the User Dashboard**

The student opens the Smart Parcel Locker website using a smartphone, tablet or computer.

The homepage displays:

```
UTS SMART PARCEL LOCKER

Find and collect your parcel.

Search your name:

[ Enter your name ] [ Search ]
```

The page also displays the complete six-locker layout.

Example:

```
+----------------+----------------+----------------+
|   LOCKER 01    |   LOCKER 02    |   LOCKER 03    |
|    OCCUPIED    |      DEMO      |      DEMO      |
|      Law       |       -        |       -        |
+----------------+----------------+----------------+
|   LOCKER 04    |   LOCKER 05    |   LOCKER 06    |
|      DEMO      |      DEMO      |      DEMO      |
|       -        |       -        |       -        |
+----------------+----------------+----------------+
```

The locker layout automatically reflects the information stored in the cloud database.

Recommended status colors:

| Status | Color |
| ----- | ----- |
| Vacant | Green |
| Occupied | Orange |
| Operation in Progress | Blue |
| Error | Red |
| Demo / Not Connected | Grey |

For the prototype, the locker slot can display the assigned receiver's name. For an actual public deployment, student names should be masked or protected appropriately.

Student IDs should not be publicly displayed.

## **6.2 Step 2: Search for a Parcel**

The student enters their name into the search bar.

Example:

```
Law
```

The dashboard queries the cloud database for active parcel assignments associated with the student's name.

The system retrieves:

* Student name.  
* Total parcel quantity.  
* Assigned locker locations.  
* Current parcel status.

The search should support case-insensitive matching.

If multiple students have the same name, an appropriate identity-selection or verification mechanism should be provided in the future.

## **6.3 Step 3: Parcel Found**

If a matching parcel assignment exists, the dashboard displays a pop-up message.

```
PARCEL FOUND

Student: Law

Total Parcels: 1

Locker Location: Locker 01

Your parcel is ready for collection.

Please proceed to the locker and
tap your student card.
```

The corresponding locker should also be highlighted in the locker layout.

The system should support multiple parcel assignments in different lockers in the future.

However, the current prototype only supports one physical locker and one active parcel assignment.

## **6.4 Step 4: No Parcel Found**

If no matching parcel assignment exists, the dashboard displays:

```
NO PARCEL FOUND

There are currently no parcels
assigned to this student.

Please check again later.
```

No physical hardware operation will be triggered.

## **6.5 Step 5: Proceed to the Physical Locker**

After confirming that a parcel is available, the student proceeds to the physical locker.

The student must scan their registered RFID card to collect the parcel.

The User Dashboard does not provide an Open Locker button.

Knowing the student's name or locker number must not grant permission to open the locker.

## **6.6 Step 6: Automatic Dashboard Update**

After the student successfully collects the parcel, the ESP32 updates the locker status through the cloud database.

The User Dashboard automatically updates:

* Locker status.  
* Parcel owner.  
* Parcel quantity.  
* Parcel availability.

If the student searches for their name again, the system displays No Parcel Found.

No manual website refresh should be required while the dashboard is connected to real-time database updates.

---

# **7\. ESP32 System Initialization Flow**

When the ESP32 is powered on, the following initialization process occurs:

1. Initialize the microcontroller.  
2. Initialize serial communication.  
3. Initialize the TFT display.  
4. Initialize the RFID reader.  
5. Initialize the ultrasonic sensor.  
6. Initialize the servo motor controller.  
7. Initialize non-volatile storage.  
8. Load registered student information.  
9. Load locker occupancy and parcel assignments.  
10. Check whether a previous operation was interrupted.  
11. Validate available hardware information.  
12. Initialize the cloud communication interface when implemented.  
13. Enter the normal idle state if no critical errors exist.

The TFT displays:

```
UTS SMART PARCEL LOCKER

Initializing system...

Please wait.
```

If a critical component fails, the system displays an appropriate error message.

The system must not pretend that initialization was successful when a required component is unavailable.

If an interrupted operation is detected after a reboot, the system should enter a recovery state instead of blindly moving the servo.

---

# **8\. TFT Screen — Normal Idle Status**

The TFT screen must use landscape or horizontal orientation.

The normal idle screen must have:

* A light-blue background.  
* The actual University of Technology Sarawak logo.  
* Dark navy text.  
* A clean and professional layout.  
* Centered instructions.  
* English language.

The original UTS logo image will be uploaded into the VS Code project.

The firmware must use the actual uploaded image, not a manually recreated logo.

The logo should maintain its original aspect ratio and must not appear stretched or distorted.

The idle screen displays:

```
+--------------------------------------+
|                                      |
|              [UTS LOGO]              |
|                                      |
|         SMART PARCEL LOCKER          |
|                                      |
|         Tap your student card        |
|         to collect your parcel       |
|                                      |
+--------------------------------------+
```

The UTS logo is only required on the idle screen.

The display should remain stable without unnecessary flickering or continuous full-screen refreshing.

---

# **9\. Student Parcel Collection — Complete ESP32 Workflow**

## **9.1 Step 1: Student Scans RFID Card**

The student approaches the locker and taps their registered RFID card against the RFID reader.

The RFID reader reads the card's UID and passes it to the ESP32.

The ESP32 checks whether the card UID matches a registered student record.

```
RFID Card Scanned
        |
        v
Read Card UID
        |
        v
Search Registered Student Records
        |
        v
Validate Student Identity
```

The ESP32 should prevent repeated scans when the same card remains near the reader.

## **9.2 Step 2: Validate Student Identity**

The ESP32 checks:

* Whether the RFID card is registered.  
* Whether the registered student has an active parcel.  
* Which locker is assigned to the student.  
* Whether the locker is available for collection.  
* Whether another operation is currently active.  
* Whether the local parcel assignment is consistent with the sensor reading.

Only a registered student with an authorized parcel assignment may initiate student collection.

## **9.3 Step 3: Access Granted**

If the RFID card belongs to Law and an active parcel is assigned to Locker 01, the TFT displays:

```
+--------------------------------------+
|           ACCESS GRANTED             |
|                                      |
|          Welcome, [Full Name]        |
|       Student ID: Bcs24020044        |
|                                      |
|          YOUR PARCEL IS IN           |
|                                      |
|              LOCKER 01               |
|                                      |
|      Please collect your parcel.     |
+--------------------------------------+
```

The student's full registered name should be displayed where screen space allows.

The ESP32 records the successful RFID authorization event.

## **9.4 Step 4: Open the Locker Door**

The ESP32 sends an opening command to the servo motor.

Servo configuration:

* Closed position: 0 degrees.  
* Open position: 100 degrees.  
* Movement style: Smooth incremental movement.

```
Closed Position                  Open Position

      0°  ---------------------------> 100°
```

The servo must move smoothly instead of changing its position abruptly.

The system changes its operational state to COLLECTION\_OPENING and then COLLECTION\_WAITING.

The parcel assignment remains active.

The locker must not become Vacant simply because the door has opened.

## **9.5 Step 5: Monitor Parcel Presence**

After the servo reaches its commanded open position, the ESP32 continuously monitors the ultrasonic sensor.

The standardized parcel detection threshold is 8 cm.

| Sensor Distance | Interpretation |
| ----- | ----- |
| Less than or equal to 8 cm | Parcel present |
| Greater than 8 cm | Parcel absent |
| Invalid reading | Unknown |
| No echo / Timeout | Unknown |

Example:

```
Ultrasonic sensor reading: 5 cm

Parcel status: Present

Locker remains open.
```

The TFT displays:

```
LOCKER 01

Please collect your parcel.

Locker door is open.
```

## **9.6 Step 6: Detect Parcel Removal**

When the student removes the parcel, the ultrasonic distance should increase beyond 8 cm.

Example:

```
Before removal: 5 cm

After removal: 16 cm
```

The ESP32 begins a continuous five-second confirmation period.

The locker must not close immediately after a single distance measurement exceeds 8 cm.

## **9.7 Step 7: Five-Second Closing Countdown**

The TFT displays:

```
+--------------------------------------+
|                                      |
|           LOCKER CLOSING             |
|                                      |
|                  5                   |
|                                      |
|       Please keep your hands clear.  |
|                                      |
+--------------------------------------+
```

The countdown progresses as follows:

```
5 -> 4 -> 3 -> 2 -> 1
```

The countdown itself serves as the five-second continuous confirmation period.

The system must not introduce an unnecessary additional five-second delay.

Example:

| Time | Distance | Action |
| ----- | ----- | ----- |
| Second 1 | 16 cm | Continue countdown |
| Second 2 | 16 cm | Continue countdown |
| Second 3 | 15 cm | Continue countdown |
| Second 4 | 16 cm | Continue countdown |
| Second 5 | 16 cm | Begin closing |

If the distance becomes less than or equal to 8 cm during the countdown:

* Cancel the countdown.  
* Reset the confirmation timer.  
* Keep the locker open.  
* Continue monitoring.

If an ultrasonic reading becomes invalid:

* Cancel the countdown.  
* Reset the confirmation timer.  
* Do not interpret the invalid reading as parcel removal.

## **9.8 Step 8: Close the Locker Door**

When the distance remains continuously greater than 8 cm for five seconds, the ESP32 begins the closing operation.

The servo moves smoothly from 100 degrees back to 0 degrees.

```
Open Position                    Closed Position

     100° ----------------------------> 0°
```

The TFT displays:

```
CLOSING LOCKER 01

Please keep clear.
```

The ESP32 continues monitoring relevant sensor conditions during the closing operation.

If the parcel reappears or the measurement becomes invalid, the firmware should interrupt automatic closure and enter an appropriate recovery state.

The ultrasonic sensor is only a parcel presence sensor. It cannot guarantee that a person's hand is outside the closing path.

## **9.9 Step 9: Complete the Collection Transaction**

After the servo completes its commanded closing movement and the sensor reconfirms parcel absence, the ESP32 updates the locker and parcel records.

| Field | Before Collection | After Collection |
| ----- | ----- | ----- |
| Locker Status | Occupied | Vacant |
| Parcel Owner | Law | None |
| Student ID | Bcs24020044 | None |
| Parcel Quantity | 1 | 0 |
| Servo Target Angle | 100 degrees | 0 degrees |
| Transaction Status | Pending | Completed |

The ESP32 must:

* Remove the active parcel assignment.  
* Update the locker occupancy to Vacant.  
* Update the student's parcel quantity to zero.  
* Save the updated information to non-volatile storage.  
* Generate a collection completion event.  
* Record the activity log.  
* Synchronize the information with Firebase when cloud integration is available.

The student's registered RFID identity must remain in the system.

Only the completed parcel assignment is removed.

## **9.10 Step 10: Display Successful Collection**

The TFT displays:

```
+--------------------------------------+
|                                      |
|        COLLECTION SUCCESSFUL         |
|                                      |
|          Thank you, Law!             |
|                                      |
|      Your parcel has been collected. |
|                                      |
|           Have a nice day!           |
|                                      |
+--------------------------------------+
```

The success message remains visible for five seconds.

After five seconds, the screen returns to the normal idle screen with the UTS logo.

## **9.11 Step 11: Synchronize Both Dashboards**

The collection completion event is sent to the cloud database.

```
ESP32
  |
  v
Collection Completed Event
  |
  v
Firebase Database
  |
  +-------------------+
  |                   |
  v                   v
User Dashboard    Admin Dashboard
```

Both dashboards automatically display Locker 01 as Vacant.

Law's parcel quantity becomes zero.

---

# **10\. Student Collection Exception Flows**

## **10.1 Unregistered RFID Card**

If an unregistered RFID card is scanned, the TFT displays:

```
ACCESS DENIED

Unregistered card.

Please use your student card.
```

The system must:

* Keep the servo closed.  
* Reject the access attempt.  
* Record an unauthorized access event.  
* Display the message for three seconds.  
* Return to the idle screen.

## **10.2 Registered Student Without a Parcel**

If Law scans the registered card after collecting the parcel, the TFT displays:

```
NO PARCEL FOUND

Welcome, [Full Name]

Student ID: Bcs24020044

No parcel is currently assigned to you.

Please check again later.
```

The system must:

* Recognize the student.  
* Display the student information.  
* Keep the servo closed.  
* Record the collection attempt.  
* Return to the idle screen after five seconds.

## **10.3 Collection Timeout**

If the student does not remove the parcel within 30 seconds after the locker opens, the TFT displays:

```
PLEASE COLLECT YOUR PARCEL

Locker 01 is still open.
```

The system records a collection timeout warning.

The locker remains open.

The ESP32 must not force the door closed merely because 30 seconds have passed.

The normal collection operation continues until:

* Parcel removal is confirmed.  
* A controlled recovery operation is performed.  
* An authorized administrator resolves the situation.

## **10.4 Additional RFID Scans During Collection**

If another RFID card is scanned while the current collection operation is active, the ESP32 must ignore the new scan.

The system must not:

* Start another collection operation.  
* Open or close the servo unexpectedly.  
* Replace the current student's information.  
* Interrupt the ongoing countdown.

## **10.5 Ultrasonic Sensor Failure**

If the sensor produces invalid readings, the system must not classify the locker as empty or occupied based on those readings alone.

The system should display an appropriate warning and record the issue.

Automatic closure must be suspended when the required sensor confirmation is unavailable.

## **10.6 Parcel Status Discrepancy**

Example:

* Database status: Occupied.  
* Assigned parcel owner: Law.  
* Ultrasonic sensor: Parcel absent.

The system must not automatically complete the parcel collection.

Instead, it should:

* Report a parcel status mismatch.  
* Preserve the parcel ownership record.  
* Log the discrepancy.  
* Request administrator reconciliation.

---

# **11\. Administrator Dashboard — Complete Workflow**

## **11.1 Administrator Login**

The administrator opens the Admin Login page.

```
ADMIN LOGIN

Username:
[ Law ]

Password:
[ ******** ]

[ Login ]
```

The system validates the administrator's credentials through the authentication service.

If authentication succeeds, the administrator is redirected to the Admin Dashboard.

If authentication fails, the system displays:

```
Invalid username or password.
Please try again.
```

All administrative operations must be protected by authenticated administrator permissions.

## **11.2 Administrator Dashboard Overview**

The administrator dashboard displays the complete system overview.

Example:

| Information | Initial Value |
| ----- | ----- |
| Total Locker Slots | 6 |
| Connected Physical Lockers | 1 |
| Vacant Physical Lockers | 0 |
| Occupied Physical Lockers | 1 |
| Parcels Awaiting Collection | 1 |
| Device Status | Online when connected |

The six-locker layout is displayed.

The administrator can select Locker 01 to view its information and available operations.

## **11.3 Administrator Navigation**

The Admin Dashboard should contain the following sections:

* Overview.  
* Locker Management.  
* Deposit Parcel.  
* Student Records.  
* Activity Logs.  
* Device Status.  
* Settings.  
* Logout.

## **11.4 Locker Details**

When the administrator selects Locker 01, the dashboard displays:

```
LOCKER 01

Status: Occupied

Receiver: Law

Student ID: Bcs24020044

Parcel Quantity: 1

Device Status: Online

Door Command Status: Closed

[ View Details ]

[ Open Locker ]
```

If the locker is vacant, the dashboard also provides:

```
[ Deposit Parcel ]
```

The dashboard must distinguish between confirmed completed operations and operations that are still pending.

---

# **12\. Administrator Parcel Deposit — Complete Workflow**

## **12.1 Step 1: Receive a New Parcel**

The administrator receives a parcel delivered to the university.

The administrator identifies the parcel receiver from the parcel label.

Example:

```
Parcel Receiver: Law
```

## **12.2 Step 2: Select a Vacant Locker**

The administrator opens the Admin Dashboard and selects a vacant locker.

Example:

```
LOCKER 01

Status: VACANT

[ Deposit Parcel ]

[ Open Locker ]
```

The system must verify that:

* The selected locker is physically functional.  
* The locker is vacant.  
* The locker is not currently busy.  
* The device is available for remote operations.  
* No unresolved critical error exists.

The administrator cannot assign a new parcel to an already occupied locker.

## **12.3 Step 3: Enter Receiver Information**

The administrator selects Deposit Parcel.

The dashboard displays a form.

```
DEPOSIT NEW PARCEL

Selected Locker: Locker 01

Receiver Name:
[ Law ]

Student ID:
[ Bcs24020044 ]

Parcel Quantity:
[ 1 ]

[ Cancel ] [ Confirm & Open Locker ]
```

The administrator should be able to search for the receiver using the registered student name.

The system should automatically retrieve the matching student ID.

Using a unique student ID prevents incorrect assignments when two students have the same name.

The current prototype supports one parcel per physical locker.

## **12.4 Step 4: Submit Deposit Request**

When the administrator clicks Confirm & Open Locker, the system performs the following:

1. Verify administrator authorization.  
2. Validate the receiver information.  
3. Confirm that Locker 01 is vacant.  
4. Reserve the locker for the pending deposit.  
5. Generate a unique deposit command.  
6. Send the command to the ESP32 through the cloud.  
7. Record the administrator's deposit request.  
8. Display the pending operation status.

The Admin Dashboard displays:

```
Opening Locker 01...

Waiting for device confirmation.
```

The locker must not immediately become Occupied.

The parcel has not yet been physically deposited.

## **12.5 Step 5: ESP32 Receives Deposit Command**

The ESP32 receives the authorized deposit command.

The command contains information such as:

* Command ID.  
* Device ID.  
* Locker ID.  
* Student ID.  
* Operation type.  
* Administrator identity.

The ESP32 validates the command and checks whether another operation is active.

If the command is accepted, the ESP32 acknowledges it.

Command acceptance does not mean the deposit operation has completed.

## **12.6 Step 6: Open Locker for Deposit**

The servo moves smoothly from 0 degrees to 100 degrees.

The TFT displays:

```
ADMIN MODE

LOCKER 01

PARCEL DEPOSIT

Please place the parcel inside.
```

The administrator does not need to scan an RFID card.

The Admin Dashboard updates the operation status to Depositing after receiving the appropriate device status.

## **12.7 Step 7: Administrator Places the Parcel Inside**

The administrator places the parcel inside Locker 01\.

The ultrasonic sensor detects the distance change.

Example:

```
Before deposit: 16 cm

After deposit: 5 cm
```

When the measured distance becomes less than or equal to 8 cm, the ESP32 starts the continuous five-second confirmation period.

## **12.8 Step 8: Confirm Parcel Presence**

The TFT displays the closing countdown.

```
LOCKER CLOSING

5

Please keep your hands clear.
```

The distance must remain less than or equal to 8 cm continuously for five seconds.

| Time | Distance | Action |
| ----- | ----- | ----- |
| Second 1 | 5 cm | Continue countdown |
| Second 2 | 5 cm | Continue countdown |
| Second 3 | 6 cm | Continue countdown |
| Second 4 | 5 cm | Continue countdown |
| Second 5 | 5 cm | Begin closing |

If the parcel is removed or the distance becomes greater than 8 cm before confirmation finishes, the countdown resets.

Invalid readings also reset the confirmation timer.

The locker remains open until the required condition is satisfied or the operation is safely resolved.

## **12.9 Step 9: Automatically Close Locker**

After five seconds of continuous parcel presence confirmation, the servo returns smoothly from 100 degrees to 0 degrees.

The administrator does not need to click Close Locker during the normal deposit workflow.

The ESP32 reconfirms parcel presence after completing the commanded movement.

## **12.10 Step 10: Complete Parcel Assignment**

After successful completion, the ESP32 updates the locker information.

| Field | Before Deposit | After Deposit |
| ----- | ----- | ----- |
| Locker Status | Vacant | Occupied |
| Receiver | None | Law |
| Student ID | None | Bcs24020044 |
| Parcel Quantity | 0 | 1 |
| Deposit Status | Pending | Completed |
| Servo Target Angle | 100 degrees | 0 degrees |

The system saves the parcel assignment in persistent storage.

The ESP32 sends the completed transaction to the cloud database.

## **12.11 Step 11: Display Deposit Success**

The TFT displays:

```
PARCEL DEPOSITED

LOCKER 01

Status: Occupied

Parcel assigned successfully.
```

The message remains visible for five seconds before returning to the idle screen.

The Admin Dashboard displays:

```
DEPOSIT SUCCESSFUL

Receiver: Law

Locker: Locker 01

Parcel Quantity: 1
```

The User Dashboard automatically updates the locker slot to Occupied and displays the assigned parcel information.

---

# **13\. Administrator Override — Complete Workflow**

## **13.1 Purpose**

Administrator Override allows an authorized administrator to open a physical locker without requiring a student RFID card.

This operation is intended for situations such as:

* Maintenance.  
* Locker inspection.  
* Student RFID card malfunction.  
* Incorrect parcel placement.  
* Hardware troubleshooting.  
* Manual parcel recovery.

## **13.2 Step 1: Select Locker**

The administrator selects Locker 01 from the Admin Dashboard.

The administrator can request an override whether the locker is Vacant or Occupied, provided no conflicting or unsafe operation is active.

The administrator clicks Open Locker.

## **13.3 Step 2: Enter Mandatory Reason**

The dashboard displays:

```
ADMIN OVERRIDE

Selected Locker: Locker 01

Current Status: Occupied

Reason for Opening:
[ Maintenance inspection ]

This operation will be recorded
in the activity log.

[ Cancel ] [ Confirm & Open ]
```

The reason field is mandatory.

An empty reason must prevent the command from being submitted.

## **13.4 Step 3: Send Override Command**

The backend verifies administrator authorization.

The override command is sent to the ESP32 through the cloud database or secure backend.

The command includes:

* Command ID.  
* Locker ID.  
* Administrator ID.  
* Operation type.  
* Override reason.

The system records the override request.

## **13.5 Step 4: Open Locker**

The ESP32 validates the command.

The servo moves smoothly from 0 degrees to 100 degrees.

The TFT displays:

```
ADMIN ACCESS

LOCKER 01

Authorized Access
```

The existing parcel assignment remains unchanged.

Opening a locker for maintenance must not automatically remove its parcel assignment.

## **13.6 Step 5: Complete Administrator Operation**

After completing the inspection or maintenance, the administrator ensures that the physical door area is clear and clicks Close Locker through the Admin Dashboard.

The closure request is recorded.

The ESP32 performs the commanded closing movement, subject to the implemented safety and operation-state checks.

## **13.7 Step 6: Recheck Parcel Status**

After the override operation, the ESP32 compares the detected parcel presence with the recorded occupancy.

Example A:

* Previous occupancy: Occupied.  
* Sensor confirms parcel present.  
* Final occupancy: Occupied.

Example B:

* Previous occupancy: Vacant.  
* Sensor confirms parcel absent.  
* Final occupancy: Vacant.

Example C:

* Previous occupancy: Occupied.  
* Sensor now indicates parcel absent.  
* Final status: Reconciliation Required.

If a discrepancy exists, the system must not silently delete the parcel assignment.

The administrator must explicitly resolve the discrepancy.

## **13.8 Step 7: Record Override History**

The activity log records:

* Administrator identity.  
* Locker ID.  
* Opening reason.  
* Operation timestamp.  
* Previous occupancy.  
* Operation result.  
* Closing request.  
* Any detected discrepancies.

---

# **14\. Differences Between the Three Main Operations**

| Requirement | Student Collection | Admin Deposit | Admin Override |
| ----- | ----- | ----- | ----- |
| Initiated By | Student | Administrator | Administrator |
| Trigger | RFID card | Website command | Website command |
| RFID Required | Yes | No | No |
| Initial Occupancy | Occupied | Vacant | Either |
| Servo Opening Angle | 100 degrees | 100 degrees | 100 degrees |
| Automatic Closing | Yes | Yes | No |
| Closing Condition | Distance greater than 8 cm for 5 seconds | Distance less than or equal to 8 cm for 5 seconds | Authorized manual closing request |
| Mandatory Override Reason | No | No | Yes |
| Final Occupancy | Vacant | Occupied | Depends on confirmed status |
| Activity Log | Required | Required | Required |
| Cloud Synchronization | Required when connected | Required | Required |

The three workflows use the same ESP32 hardware but operate under different system states and conditions.

---

# **15\. ESP32 Hardware Logic**

## **15.1 RFID Reader**

The RFID reader acts as the student authentication input device.

Its responsibilities include:

* Detecting RFID cards.  
* Reading card UIDs.  
* Matching UIDs with registered students.  
* Rejecting unauthorized cards.  
* Preventing repeated scanning.  
* Ignoring conflicting scans during active operations.

The existing registered RFID UID must be preserved.

UID-based authentication is acceptable for the university prototype but is not equivalent to secure production-grade smart-card authentication.

## **15.2 TFT Display**

The TFT acts as the main physical user interface.

Required display screens include:

| Screen | Purpose |
| ----- | ----- |
| Initialization | Display startup status |
| Idle | Display UTS logo and scanning instructions |
| Verifying Card | Show authentication progress |
| Access Granted | Display student information |
| Waiting for Collection | Instruct student to remove parcel |
| Closing Countdown | Display countdown from 5 to 1 |
| Closing | Display door closing status |
| Collection Successful | Confirm successful collection |
| Access Denied | Reject unregistered RFID cards |
| No Parcel Found | Inform registered students without parcels |
| Collection Timeout | Remind student after 30 seconds |
| Admin Deposit | Instruct administrator to deposit parcel |
| Deposit Successful | Confirm parcel assignment |
| Admin Override | Display authorized administrator operation |
| System Error | Display hardware or operation errors |

All screens should use landscape orientation, English text and a consistent professional visual style.

## **15.3 Servo Motor**

The servo motor controls the physical locker door.

Configuration:

```
Closed Angle: 0 degrees

Open Angle: 100 degrees

Movement: Smooth incremental movement
```

The ESP32 should avoid repeated and conflicting servo commands.

Servo movement must not unnecessarily block RFID monitoring, serial communication or sensor measurement.

The prototype does not contain a separate door-position sensor.

Therefore, the system can only report that the servo reached its commanded position. It cannot independently verify the actual physical door position.

## **15.4 Ultrasonic Sensor**

The ultrasonic sensor detects whether a parcel is present.

Configuration:

```
Parcel Detection Threshold: 8 cm

Confirmation Period: 5 seconds

Collection Reminder: 30 seconds
```

Parcel presence:

```
Distance <= 8 cm
```

Parcel absence:

```
Distance > 8 cm
```

The firmware should use suitable filtering and continuous valid measurements to reduce false detections.

A single invalid measurement or missing echo must not be interpreted as parcel absence.

The actual locker dimensions, sensor placement and parcel sizes must be tested to ensure the 8 cm threshold works reliably.

## **15.5 ESP32 Non-Volatile Storage**

The ESP32 must use persistent storage, such as Preferences or NVS where supported.

The local storage contains:

* Registered student information.  
* RFID UID.  
* Locker occupancy.  
* Parcel assignment.  
* Parcel quantity.  
* Pending transaction information.  
* Recent important activity events.  
* Configuration values.  
* Recovery information.

The stored information must remain available after the ESP32 restarts.

---

# **16\. Complete System State Flow**

## **16.1 Student Collection State Flow**

```
SYSTEM IDLE
     |
     v
RFID CARD SCANNED
     |
     v
VERIFY STUDENT
     |
     +---- Invalid Card ----> ACCESS DENIED
     |                              |
     |                              v
     |                             IDLE
     |
     +---- No Parcel -------> NO PARCEL FOUND
     |                              |
     |                              v
     |                             IDLE
     |
     v
ACCESS GRANTED
     |
     v
OPENING LOCKER
     |
     v
COLLECTION WAITING
     |
     v
PARCEL ABSENT (> 8 cm)
     |
     v
FIVE-SECOND CONFIRMATION
     |
     +---- Parcel Detected Again
     |              |
     |              v
     |      COLLECTION WAITING
     |
     v
CLOSING LOCKER
     |
     v
VERIFY FINAL PARCEL ABSENCE
     |
     v
UPDATE STATUS TO VACANT
     |
     v
SAVE AND SYNCHRONIZE DATA
     |
     v
COLLECTION SUCCESSFUL
     |
     v
IDLE
```

## **16.2 Administrator Deposit State Flow**

```
ADMIN LOGIN
     |
     v
SELECT VACANT LOCKER
     |
     v
ENTER RECEIVER INFORMATION
     |
     v
CONFIRM AND OPEN
     |
     v
SEND CLOUD COMMAND
     |
     v
ESP32 VALIDATES COMMAND
     |
     v
OPENING LOCKER
     |
     v
WAITING FOR PARCEL
     |
     v
PARCEL PRESENT (<= 8 cm)
     |
     v
FIVE-SECOND CONFIRMATION
     |
     +---- Parcel Removed Again
     |              |
     |              v
     |       WAITING FOR PARCEL
     |
     v
CLOSING LOCKER
     |
     v
VERIFY FINAL PARCEL PRESENCE
     |
     v
UPDATE STATUS TO OCCUPIED
     |
     v
SAVE PARCEL ASSIGNMENT
     |
     v
SYNCHRONIZE BOTH DASHBOARDS
     |
     v
DEPOSIT SUCCESSFUL
     |
     v
IDLE
```

## **16.3 Administrator Override State Flow**

```
ADMIN LOGIN
     |
     v
SELECT LOCKER
     |
     v
CLICK OPEN LOCKER
     |
     v
ENTER MANDATORY REASON
     |
     v
VALIDATE ADMIN AUTHORIZATION
     |
     v
SEND OVERRIDE COMMAND
     |
     v
ESP32 OPENS LOCKER
     |
     v
ADMIN OVERRIDE ACTIVE
     |
     v
ADMIN COMPLETES OPERATION
     |
     v
ADMIN REQUESTS CLOSURE
     |
     v
ESP32 CLOSES LOCKER
     |
     v
CHECK PARCEL CONSISTENCY
     |
     +---- Discrepancy Detected
     |              |
     |              v
     |     RECONCILIATION REQUIRED
     |
     v
SAVE ACTIVITY LOG
     |
     v
SYNCHRONIZE STATUS
     |
     v
IDLE
```

---

# **17\. Locker Status Management**

The system must separate locker occupancy, operational state and door command state.

## **17.1 Occupancy Status**

* VACANT: No active parcel assignment.  
* OCCUPIED: A parcel is assigned to the locker.  
* UNKNOWN: The physical or recorded occupancy cannot currently be determined.

## **17.2 Operational State**

Possible operational states include:

```
BOOTING
INITIALIZING
IDLE
VERIFYING_CARD
ACCESS_DENIED
NO_PARCEL
COLLECTION_OPENING
COLLECTION_WAITING
COLLECTION_CONFIRMING
COLLECTION_CLOSING
COLLECTION_COMPLETED
DEPOSIT_OPENING
DEPOSIT_WAITING
DEPOSIT_CONFIRMING
DEPOSIT_CLOSING
DEPOSIT_COMPLETED
ADMIN_OVERRIDE_OPENING
ADMIN_OVERRIDE_ACTIVE
ADMIN_OVERRIDE_CLOSING
RECOVERY_REQUIRED
ERROR
```

## **17.3 Door Command State**

Possible door command states include:

```
CLOSED_COMMANDED
OPENING
OPEN_COMMANDED
CLOSING
UNKNOWN
```

These three categories must remain separate.

For example, a locker can be Occupied while its door is open during student collection.

A locker can also be Vacant while its door is open during administrator deposit.

Opening a door alone must never determine the final occupancy status.

---

# **18\. Firebase Cloud Database Structure**

The cloud database should contain the following main collections or data sections:

```
Firebase Database
|
+-- students
|
+-- administrators
|
+-- lockers
|
+-- parcels
|
+-- devices
|
+-- commands
|
+-- activity_logs
|
+-- system_settings
```

## **18.1 Student Records**

Example:

```
{
  "student_id": "Bcs24020044",
  "student_name": "Law",
  "registered": true,
  "active_parcel_count": 1,
  "assigned_lockers": [1]
}
```

RFID credentials must be stored in a protected data section that is not accessible through the public dashboard.

## **18.2 Locker Records**

Example:

```
{
  "locker_id": 1,
  "locker_name": "Locker 01",
  "physical_locker": true,
  "occupancy_status": "OCCUPIED",
  "operation_state": "IDLE",
  "receiver_name": "Law",
  "student_id": "Bcs24020044",
  "parcel_count": 1,
  "door_command_state": "CLOSED_COMMANDED",
  "physical_door_verified": false,
  "servo_target_angle": 0,
  "distance_cm": 5.4,
  "distance_valid": true,
  "parcel_detected": true
}
```

## **18.3 Device Records**

Example:

```
{
  "device_id": "uts-locker-esp32-01",
  "device_type": "ESP32",
  "connected_locker": 1,
  "online": true,
  "firmware_version": "1.0.0",
  "operation_state": "IDLE"
}
```

Device online status should be determined using a heartbeat or last-seen mechanism.

## **18.4 Parcel Records**

Example:

```
{
  "parcel_id": "PARCEL001",
  "student_id": "Bcs24020044",
  "receiver_name": "Law",
  "locker_id": 1,
  "status": "AWAITING_COLLECTION",
  "quantity": 1
}
```

The parcel history can retain completed transactions while removing them from the student's active parcel assignments.

## **18.5 Command Records**

Example administrator deposit command:

```
{
  "command_id": "CMD001",
  "device_id": "uts-locker-esp32-01",
  "command_type": "DEPOSIT",
  "locker_id": 1,
  "student_id": "Bcs24020044",
  "actor_type": "ADMIN",
  "actor_id": "Law",
  "status": "PENDING"
}
```

Example administrator override command:

```
{
  "command_id": "CMD002",
  "device_id": "uts-locker-esp32-01",
  "command_type": "ADMIN_OPEN",
  "locker_id": 1,
  "actor_type": "ADMIN",
  "actor_id": "Law",
  "reason": "Maintenance inspection",
  "status": "PENDING"
}
```

These are illustrative data structures, not actual live database records.

---

# **19\. Cloud Command Execution Flow**

Every remote operation must follow a structured command lifecycle.

```
Administrator Requests Operation
              |
              v
Backend Validates Authorization
              |
              v
Command Created
              |
              v
PENDING
              |
              v
ESP32 Receives Command
              |
              v
ACCEPTED
              |
              v
IN_PROGRESS
              |
              v
ESP32 Executes Hardware Operation
              |
              +------ Failed ------> FAILED
              |
              v
COMPLETED
              |
              v
Database Updated
              |
              v
Dashboards Synchronized
```

Recommended command statuses:

| Status | Meaning |
| ----- | ----- |
| Pending | Command created but not processed |
| Accepted | ESP32 has accepted the command |
| In Progress | Hardware operation is ongoing |
| Completed | Operation finished successfully |
| Failed | Operation encountered an error |
| Rejected | Command did not pass validation |
| Expired | Command is no longer valid |
| Cancelled | Pending command was cancelled |

A unique command ID must be used to prevent duplicate command execution.

Expired or outdated remote opening commands must not be executed automatically after the ESP32 reconnects.

A successful command submission must not be presented as a successful physical operation until the ESP32 provides the relevant completion event.

---

# **20\. Real-Time Synchronization**

Both dashboards must share the same authoritative cloud records.

## **20.1 Student Collection Synchronization**

```
Student scans RFID card
          |
          v
ESP32 verifies student
          |
          v
Student collects parcel
          |
          v
ESP32 completes collection
          |
          v
ESP32 saves local records
          |
          v
Firebase receives completion event
          |
          +-------------------+
          |                   |
          v                   v
User Dashboard         Admin Dashboard
Locker Vacant          Locker Vacant
Parcel Count 0         Activity Recorded
```

## **20.2 Administrator Deposit Synchronization**

```
Administrator assigns parcel
          |
          v
Firebase creates deposit command
          |
          v
ESP32 opens locker
          |
          v
Administrator deposits parcel
          |
          v
ESP32 confirms parcel presence
          |
          v
ESP32 closes locker
          |
          v
Firebase receives completion event
          |
          +-------------------+
          |                   |
          v                   v
User Dashboard         Admin Dashboard
Parcel Available       Locker Occupied
Locker 01              Receiver Assigned
```

Both dashboards must update automatically without requiring manual refresh during normal connected operation.

---

# **21\. Activity Logging System**

The system must record all important administrative, student and hardware operations.

Required activity categories include:

* System initialization.  
* Device connected.  
* Device disconnected.  
* RFID card scanned.  
* Student authenticated.  
* Access denied.  
* No parcel found.  
* Student collection started.  
* Locker opening commanded.  
* Servo opening movement completed.  
* Parcel detected.  
* Parcel removed.  
* Collection countdown started.  
* Collection countdown cancelled.  
* Collection timeout.  
* Locker closing commanded.  
* Servo closing movement completed.  
* Collection completed.  
* Administrator login.  
* Administrator deposit requested.  
* Deposit completed.  
* Administrator override requested.  
* Administrator override reason.  
* Administrator closure requested.  
* Sensor error.  
* Parcel status discrepancy.  
* Recovery operation.  
* Unsupported locker operation.  
* System error.

Example activity log:

| Time | Actor | Activity | Locker | Details |
| ----- | ----- | ----- | ----- | ----- |
| 09:00 | System | Device Online | 01 | ESP32 connected |
| 09:05 | Law (Admin) | Deposit Requested | 01 | Receiver: Law |
| 09:05 | ESP32 | Opening Completed | 01 | Deposit mode |
| 09:06 | ESP32 | Parcel Detected | 01 | Distance: 5 cm |
| 09:06 | ESP32 | Deposit Completed | 01 | Occupied |
| 10:30 | Law (Student) | RFID Verified | 01 | Access granted |
| 10:30 | ESP32 | Opening Completed | 01 | Collection mode |
| 10:31 | ESP32 | Parcel Removed | 01 | Distance: 16 cm |
| 10:31 | ESP32 | Collection Completed | 01 | Vacant |
| 11:00 | Law (Admin) | Admin Override | 01 | Maintenance inspection |
| 11:05 | Law (Admin) | Close Requested | 01 | Inspection completed |

The Admin Dashboard should allow filtering by:

* Date.  
* Student name.  
* Locker number.  
* Activity type.  
* Administrator.  
* Operation status.

The example timestamps are illustrative.

Before cloud integration, the ESP32 can record uptime, boot identifiers and event sequence numbers.

After cloud integration, synchronized timestamps or server-generated timestamps should be used.

Passwords and raw RFID credentials must not appear in normal activity logs.

---

# **22\. Offline Operation and Local Cache**

The future Firebase cloud database will serve as the primary shared database.

The ESP32 will maintain a local cache of relevant information.

The local cache should contain:

* Registered student identity.  
* Authorized RFID information.  
* Current parcel assignment.  
* Locker occupancy.  
* Configuration.  
* Recent activity events.  
* Pending synchronization records.

## **22.1 Internet Connection Lost**

If the ESP32 loses its internet connection:

* Remote administrator commands become unavailable.  
* The dashboard displays Device Offline.  
* The dashboard must not pretend that remote commands have completed.  
* Pending hardware operation results are retained locally.  
* The device may continue an already authorized local operation where appropriate.  
* New offline student access must depend on a defined local-cache validity policy.  
* Stale or conflicting assignments must not grant unauthorized access.

The exact offline authorization validity period should be defined during cloud integration.

## **22.2 Internet Connection Restored**

When the connection is restored:

1. Reauthenticate the device.  
2. Retrieve the current cloud records.  
3. Validate the local cache.  
4. Upload pending completed transactions.  
5. Synchronize activity logs.  
6. Resolve record conflicts.  
7. Update device online status.  
8. Reject expired or duplicate commands.  
9. Resume normal connected operation.

Previously completed parcel transactions must not be duplicated.

---

# **23\. Persistent Storage and Power Failure Recovery**

The ESP32 must retain important system information after restarting.

Example:

Before restart:

```
Locker 01: VACANT

Law's Parcel Quantity: 0
```

After restart:

```
Locker 01: VACANT

Law's Parcel Quantity: 0
```

The firmware must not automatically restore Law's initial parcel assignment after every restart.

Initial demonstration records are created only when valid persistent data does not already exist.

If the system loses power during an active operation, the ESP32 must:

* Detect the interrupted transaction.  
* Preserve the previous assignment information.  
* Enter a recovery-required state.  
* Report the last known operation.  
* Retrieve the current sensor reading.  
* Avoid blindly moving the servo.  
* Require an appropriate recovery procedure.

The system must not automatically claim that the physical door is closed after an interrupted operation.

An explicit demo reset command may restore the initial demonstration data.

---

# **24\. Communication Between ESP32 and Website**

## **24.1 Phase 1: Local Communication**

During initial firmware development, the ESP32 communicates with the developer's computer through USB serial communication.

```
VS Code
   |
Serial Monitor
   |
USB COM Port
   |
ESP32
```

The actual COM port and baud rate must be identified from the existing project and connected hardware.

A default baud rate of 115200 may be used if no existing reliable configuration is available.

The Serial Monitor allows the developer to simulate future administrator operations.

## **24.2 Phase 2: Cloud Communication**

After the website and Firebase integration are implemented, the architecture becomes:

```
User Dashboard / Admin Dashboard
               |
         Hosted Website
               |
       Firebase / Backend
               |
        Wi-Fi and HTTPS
               |
             ESP32
```

The ESP32 communicates with the cloud through Wi-Fi.

HTTPS normally uses remote port 443\.

The website does not directly connect to the ESP32's USB COM port.

The system does not require exposing a public inbound HTTP server on the ESP32 or configuring router port forwarding.

The device must use an appropriate authentication mechanism and secure communication.

Administrative privileges must be validated by the backend rather than trusting a client-provided administrator name.

---

# **25\. Local Administrator Simulation**

Before developing the actual website, the administrator functionality must be simulated using VS Code Serial Monitor commands.

Recommended commands:

| Command | Function |
| ----- | ----- |
| HELP | Display available commands |
| STATUS | Display system and locker status |
| LIST\_STUDENTS | Display registered student information |
| SCAN\_UID | Read an RFID UID for diagnostics |
| DISTANCE | Display ultrasonic distance |
| MONITOR\_DISTANCE ON | Enable continuous distance monitoring |
| MONITOR\_DISTANCE OFF | Disable continuous distance monitoring |
| DEPOSIT 1 Bcs24020044 | Start parcel deposit |
| OPEN 1 Maintenance inspection | Start administrator override |
| CLOSE 1 | Request locker closure |
| LOGS | Display recent activity logs |
| RECONCILE 1 | Start controlled status reconciliation |
| RECOVER 1 | Start recovery procedure |
| TEST\_RFID | Test RFID functionality |
| TEST\_TFT | Test TFT screens |
| TEST\_ULTRASONIC | Test ultrasonic sensor |
| TEST\_SERVO | Perform supervised servo test |
| TEST\_ALL | Run available diagnostic checks |
| RESET\_DEMO CONFIRM | Restore initial demonstration records |
| VERSION | Display firmware version |
| INFO | Display hardware configuration |

Example parcel deposit:

```
DEPOSIT 1 Bcs24020044
```

Expected behavior:

1. Validate the student.  
2. Validate the selected locker.  
3. Reserve the vacant locker.  
4. Open the servo to 100 degrees.  
5. Display the administrator deposit screen.  
6. Wait for parcel placement.  
7. Detect a distance less than or equal to 8 cm.  
8. Confirm the condition for five continuous seconds.  
9. Close the servo to 0 degrees.  
10. Assign the parcel to Law.  
11. Update occupancy to Occupied.  
12. Save persistent data.  
13. Generate an activity event.

Example administrator override:

```
OPEN 1 Maintenance inspection
```

Expected behavior:

1. Validate the locker.  
2. Validate the mandatory reason.  
3. Record the override request.  
4. Open the servo.  
5. Display the administrator access screen.  
6. Wait for the administrator's closure request.

Closure command:

```
CLOSE 1
```

The local serial command handlers should later be reused by the Firebase communication layer without rewriting the core hardware logic.

---

# **26\. Security Requirements**

The system must implement the following security principles:

1. Only registered RFID cards may initiate student collection.  
2. Students may only open lockers assigned to their identities.  
3. The public User Dashboard cannot open physical lockers.  
4. Administrator operations require administrator authentication.  
5. Administrator override requires a mandatory reason.  
6. Administrative activities must be recorded.  
7. Unsupported lockers cannot execute hardware commands.  
8. Duplicate commands must not execute multiple times.  
9. Expired commands must not execute after reconnection.  
10. Invalid commands must be rejected.  
11. Administrator passwords must not be stored in ESP32 firmware.  
12. Cloud credentials must not be publicly exposed.  
13. Raw RFID UIDs must not be displayed publicly.  
14. Database security rules must restrict unauthorized writes.  
15. Student information must be appropriately protected.  
16. The ESP32 must not expose unauthenticated remote servo-control endpoints.

---

# **27\. Hardware Safety and Technical Limitations**

## **27.1 Power Supply**

All components are currently connected to the ESP32 setup.

The existing wiring and GPIO configuration should be inspected before changing anything.

The servo must not be powered directly from a GPIO pin or an unsuitable 3.3V supply.

The power supply must provide sufficient current for servo operation.

If servo movement causes brownouts or ESP32 resets, the power supply configuration must be improved.

## **27.2 Ultrasonic Sensor Voltage**

If the ultrasonic sensor uses a 5V ECHO output, the signal must be reduced to a safe voltage using an appropriate voltage divider or level shifter before reaching the ESP32 GPIO.

## **27.3 Door Position Limitation**

The prototype does not contain a separate door-position sensor.

The firmware can report the commanded servo position but cannot independently confirm that the physical door is fully open or closed.

## **27.4 Obstruction Detection Limitation**

The ultrasonic sensor is used to detect parcel presence.

It is not a dedicated obstruction or hand-safety sensor.

The five-second countdown reduces the risk of immediate closure but does not guarantee that the closing path is clear.

The current prototype must be tested under supervision.

A future production version should consider adding:

* A magnetic reed switch or limit switch.  
* A dedicated obstruction detection sensor.  
* An emergency stop or safe release mechanism.  
* Improved servo power management.

## **27.5 RFID Limitation**

The existing RFID card UID matching method is suitable for demonstration purposes.

A real university deployment should use a stronger authentication method appropriate for the university's student card technology.

---

# **28\. Complete End-to-End Demonstration Scenario**

The following scenario demonstrates a complete operational cycle.

## **Stage 1: Initial System**

* ESP32 is powered on.  
* TFT displays the UTS logo.  
* Locker 01 contains a parcel.  
* Law is the registered parcel receiver.  
* Locker 01 is Occupied.  
* Law has one parcel.  
* Both dashboards display the same information.

## **Stage 2: Student Checks Dashboard**

* Law opens the User Dashboard.  
* Law searches for their name.  
* The dashboard displays one available parcel.  
* The assigned location is Locker 01\.

## **Stage 3: Student Collects Parcel**

* Law approaches Locker 01\.  
* Law scans the registered RFID card.  
* ESP32 validates the card.  
* TFT displays student name and student ID.  
* TFT displays Locker 01\.  
* Servo moves to 100 degrees.  
* Law removes the parcel.  
* Ultrasonic distance becomes greater than 8 cm.  
* The five-second countdown begins.  
* Servo returns to 0 degrees.  
* Locker status becomes Vacant.  
* Parcel quantity becomes zero.  
* TFT displays Collection Successful.  
* Both dashboards update automatically.  
* The collection event appears in the activity log.

## **Stage 4: Student Checks Again**

* Law searches for their name again.  
* The User Dashboard displays No Parcel Found.  
* Law scans the registered card again.  
* TFT displays the student information and No Parcel Found.  
* Servo remains closed.

## **Stage 5: Administrator Deposits a New Parcel**

* The administrator receives another parcel for Law.  
* The administrator logs into the Admin Dashboard.  
* The administrator selects vacant Locker 01\.  
* The administrator enters the receiver's name.  
* The system retrieves the registered student ID.  
* The administrator clicks Confirm & Open Locker.  
* ESP32 receives the authorized command.  
* Servo moves to 100 degrees.  
* Administrator places the parcel inside.  
* Ultrasonic distance becomes less than or equal to 8 cm.  
* The five-second countdown begins.  
* Servo returns to 0 degrees.  
* Locker 01 becomes Occupied.  
* Law's parcel quantity becomes one.  
* Both dashboards update.  
* The deposit activity is recorded.

## **Stage 6: Administrator Performs Override**

* The administrator selects occupied Locker 01\.  
* The administrator clicks Open Locker.  
* The administrator enters Maintenance inspection as the reason.  
* ESP32 receives the override command.  
* Servo moves to 100 degrees.  
* Administrator inspects the locker.  
* Administrator requests closure.  
* Servo returns to 0 degrees.  
* The parcel assignment remains unchanged if parcel presence is consistent.  
* The override reason and operation results are recorded.

## **Stage 7: Final System Status**

```
Physical Locker: Locker 01

Occupancy: Occupied

Parcel Receiver: Law

Student ID: Bcs24020044

Parcel Quantity: 1

Servo Target Angle: 0 degrees

Operation State: IDLE
```

The system is ready for the next student collection.

---

# **29\. Development Phases**

## **Phase 1: Complete ESP32 Firmware**

Implement:

* Existing hardware inspection.  
* RFID authentication.  
* TFT landscape orientation.  
* Actual UTS logo rendering.  
* All required TFT screens.  
* Student collection workflow.  
* Servo movement.  
* Ultrasonic parcel detection.  
* Five-second countdown.  
* Thirty-second collection reminder.  
* Administrator deposit simulation.  
* Administrator override simulation.  
* Persistent local storage.  
* Activity logging.  
* Serial Monitor command interface.  
* Error handling.  
* Recovery procedures.  
* Hardware integration testing.

The ESP32 must function independently without requiring Firebase or the website during Phase 1\.

## **Phase 2: Cloud Integration**

Implement:

* Firebase database.  
* Administrator authentication.  
* ESP32 network communication.  
* Secure device authentication.  
* Remote command processing.  
* Command acknowledgements.  
* Completion events.  
* Real-time database synchronization.  
* Device heartbeat.  
* Local cache synchronization.  
* Offline operation policies.  
* Cloud activity logging.

## **Phase 3: Website Development**

Implement:

* User Dashboard.  
* Administrator Dashboard.  
* Six-locker layout.  
* Parcel search.  
* Parcel availability pop-up.  
* Administrator login.  
* Locker management.  
* Parcel deposit interface.  
* Remote opening interface.  
* Administrator override interface.  
* Mandatory override reason.  
* Activity logs.  
* Student records.  
* Device monitoring.  
* Responsive mobile and desktop design.

## **Phase 4: Cloud Deployment**

Implement:

* Website deployment through Vercel or another suitable hosting provider.  
* Firebase security rules.  
* HTTPS communication.  
* Environment variable configuration.  
* Secure backend operations.  
* Public website accessibility.  
* Remote ESP32 communication.  
* Real-time dashboard synchronization.

The project should aim to remain within suitable free-tier hosting and database quotas where possible.

## **Phase 5: Complete Integration and Testing**

Test:

* Student dashboard parcel search.  
* Registered RFID authentication.  
* Unregistered RFID rejection.  
* Student collection.  
* Administrator parcel deposit.  
* Administrator override.  
* Mandatory override reasons.  
* Servo movement.  
* Ultrasonic detection.  
* Countdown cancellation.  
* Persistent storage.  
* Cloud synchronization.  
* Device disconnection.  
* Device reconnection.  
* Duplicate commands.  
* Expired commands.  
* Power failure recovery.  
* Activity logging.  
* Unsupported locker rejection.  
* Mobile and desktop website responsiveness.

---

# **30\. Final Expected System Outcome**

The completed system must provide an integrated Smart Parcel Locker solution in which:

1. Students can check parcel availability through an online dashboard.  
2. Students can search their names and identify the quantity and locations of their parcels.  
3. Only registered students with authorized parcel assignments can open the physical locker using RFID cards.  
4. The TFT displays the UTS logo, student information, assigned locker number, instructions, countdowns and operation results.  
5. The servo automatically opens and closes the locker according to the relevant operation.  
6. The ultrasonic sensor detects parcel presence and removal using a standardized 8 cm threshold.  
7. Parcel presence or removal must be continuously confirmed for five seconds before automatic closure.  
8. Administrators can deposit parcels and manage lockers remotely without scanning RFID cards.  
9. Administrators can perform authorized overrides with mandatory recorded reasons.  
10. Both dashboards automatically receive synchronized locker and parcel information.  
11. Important student, administrator and hardware activities are recorded.  
12. The ESP32 retains important information after restarting.  
13. The system handles errors, conflicting operations and interrupted transactions appropriately.  
14. The website displays six lockers while only Locker 01 executes physical hardware operations.  
15. The system is designed for future expansion to multiple physical lockers.  
16. The website is hosted in the cloud and remains accessible independently of the developer's computer.  
17. The ESP32 firmware is modular and can operate locally during the initial development phase.

The final project demonstrates the integration of embedded systems, IoT communication, cloud computing, web development, database management, authentication, sensor processing, actuator control and real-time system synchronization.

