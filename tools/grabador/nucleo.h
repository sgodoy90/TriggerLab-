/* SPDX-License-Identifier: GPL-3.0-or-later */
#pragma once
#include <windows.h>
enum { P_NADA, P_VA, P_BIEN, P_MAL };                       /* estado de cada paso */
enum { PASO_SEGGER, PASO_SONDA, PASO_PLACA, PASO_CHIP, PASOS };
enum { CH_NADA, CH_VACIO, CH_FABRICA, CH_PROPIO, CH_OTRO };  /* qué tiene el chip */
enum { F_NADA, F_SIN_SEGGER, F_SIN_SONDA, F_SIN_CORRIENTE, F_SIN_CHIP, F_OTRO_CHIP, F_NIVEL2, F_SIGUE_PROTEGIDO, F_GRABAR, F_VERIFICAR, F_ARCHIVO };
typedef struct {
  int paso[PASOS], falla, chip;
  double volt;
  char serie[24], version[24];
  wchar_t jlink[MAX_PATH], dir[MAX_PATH], respaldo[MAX_PATH];
} Estado;
typedef void (*Aviso)(const wchar_t *fase);                  /* se llama cada vez que cambia algo */
extern Estado E;
extern int ingles;                                           /* la ventana sale en el idioma de Windows */
#define D(es, en) (ingles ? en : es)
void idioma(void);
int nucleo_inicio(const char *hex, int nhex, const char *script, int nscript);
int comprobar(Aviso a);                                      /* 1 = se puede grabar */
int grabar(Aviso a, int acepta_borrar);                      /* 1 = grabado y verificado */
