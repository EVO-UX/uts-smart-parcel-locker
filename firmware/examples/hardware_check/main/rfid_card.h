#pragma once
#include <stdbool.h>
bool rfid_card_init(void);
bool rfid_card_online(void);
// 0=no new card, 1=UID read, 2=registered card profile read and verified.
int rfid_card_poll(char uid_text[30],char name[17],char student_id[17]);
