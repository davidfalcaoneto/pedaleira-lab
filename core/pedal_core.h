/* pedal_core.h — API pública do núcleo DSP. Ver pedal_core.c para as regras.
 * Copyright (c) 2026 David Falcão Neto. Licença MIT. */
#ifndef PEDAL_CORE_H
#define PEDAL_CORE_H

#define PC_VERSION 1u

#if defined(__EMSCRIPTEN__)
#include <emscripten/emscripten.h>
#define PC_API EMSCRIPTEN_KEEPALIVE
#elif defined(_WIN32)
#define PC_API __declspec(dllexport)
#else
#define PC_API __attribute__((visibility("default")))
#endif

PC_API void pc_init(void);
PC_API unsigned pc_version(void);
PC_API unsigned pc_sample_rate(void);
PC_API unsigned pc_max_block(void);
PC_API unsigned pc_slot_count(void);
PC_API unsigned pc_effect_count(void);
PC_API unsigned pc_ir_max_taps(void);
PC_API unsigned pc_type_workspace(unsigned type);
PC_API unsigned pc_workspace_capacity(unsigned klass);

PC_API float *pc_input(void);
PC_API float *pc_output(void);
PC_API float *pc_ir_buffer(void);
PC_API unsigned *pc_types_buffer(void);

PC_API int pc_set_chain(const unsigned *types, unsigned count);
PC_API unsigned pc_slot_type(unsigned slot);
PC_API int pc_set_knob(unsigned slot, unsigned param, int knob);
PC_API int pc_enable(unsigned slot, unsigned on);
PC_API int pc_load_ir(unsigned slot, unsigned taps);
PC_API int pc_process(unsigned count);
PC_API unsigned pc_faults(void);
PC_API unsigned pc_limit_hits(void);

#endif
